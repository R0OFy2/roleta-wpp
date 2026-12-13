import { EventEmitter } from 'node:events';
import { rm } from 'node:fs/promises';
import QRCode from 'qrcode';
import pino from 'pino';

/**
 * Conexão com o WhatsApp via Baileys (open source, não oficial), pareada por QR Code
 * igual ao WhatsApp Web. A sessão fica salva em `pastaSessao`, então só é preciso
 * ler o QR uma vez.
 *
 * Eventos:
 *   'estado'  -> estado mudou (conectado, aguardando QR, etc.)
 *   'recibo'  -> { msgId, status: 'entregue' | 'lido' }
 */
export class WhatsApp extends EventEmitter {
  constructor({ pastaSessao, log = pino({ level: 'warn' }) }) {
    super();
    this.pastaSessao = pastaSessao;
    this.log = log;
    this.sock = null;
    this.estado = 'desconectado'; // desconectado | conectando | aguardando_qr | conectado
    this.qr = null; // imagem data:URL
    this.numero = null;
    this.cacheJid = new Map();
    this.mensagens = new Map(); // id -> conteúdo das mensagens enviadas
    this.jidPorMsg = new Map(); // id -> conversa para onde a mensagem foi
  }

  info() {
    return { estado: this.estado, qr: this.qr, numero: this.numero };
  }

  #mudar(estado, extra = {}) {
    Object.assign(this, { estado, ...extra });
    this.emit('estado', this.info());
  }

  async iniciar() {
    const baileys = await import('baileys');
    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, makeCacheableSignalKeyStore } = baileys;

    this.#mudar('conectando', { qr: null });
    const { state, saveCreds } = await useMultiFileAuthState(this.pastaSessao);
    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      /* usa a versão embutida */
    }

    const logBaileys = this.log.child({ modulo: 'baileys' });
    const sock = makeWASocket({
      // Cache das chaves em memória: evita ler/gravar dezenas de arquivos a cada envio.
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logBaileys) },
      // Se o celular de quem recebe pedir a mensagem de novo, o Baileys reenvia daqui.
      getMessage: async (key) => this.mensagens.get(key.id),
      version,
      logger: logBaileys,
      browser: Browsers.ubuntu('Roleta Amigo Oculto'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (sock !== this.sock) return; // socket antigo
      if (qr) {
        this.#mudar('aguardando_qr', { qr: await QRCode.toDataURL(qr, { margin: 1, width: 300 }) });
      }
      if (connection === 'open') {
        const id = sock.user?.id ?? '';
        this.#mudar('conectado', { qr: null, numero: id.split(':')[0].split('@')[0] || null });
        registrar(`🟢 WhatsApp conectado (+${this.numero})`);
      }
      if (connection === 'close') {
        const codigo = lastDisconnect?.error?.output?.statusCode;
        registrar(`🔴 WhatsApp desconectou (código ${codigo ?? '?'}). Reconectando...`);
        if (codigo === DisconnectReason.loggedOut) {
          // Desconectado pelo celular: apaga a sessão e gera um QR novo.
          await rm(this.pastaSessao, { recursive: true, force: true });
          this.#mudar('desconectado', { qr: null, numero: null });
        } else {
          this.#mudar('conectando', { qr: null });
        }
        setTimeout(() => this.iniciar().catch((e) => this.log.error(e)), 2000);
      }
    });

    sock.ev.on('messages.update', (atualizacoes) => {
      for (const { key, update } of atualizacoes) {
        if (!key?.fromMe || update?.status == null) continue;
        // 3 = entregue no celular, 4/5 = lido
        if (update.status === 3) this.emit('recibo', { msgId: key.id, status: 'entregue' });
        if (update.status >= 4) this.emit('recibo', { msgId: key.id, status: 'lido' });
      }
    });
  }

  /** Desconecta e apaga a sessão (para trocar de número ou ao terminar). */
  async sair() {
    try {
      await this.sock?.logout();
    } catch {
      /* já desconectado */
    }
    await rm(this.pastaSessao, { recursive: true, force: true });
  }

  /**
   * Descobre o ID do WhatsApp do número. Trata o "9º dígito" de celulares brasileiros:
   * algumas contas antigas estão registradas sem o 9.
   */
  async #resolverJid(telefone) {
    if (this.cacheJid.has(telefone)) return this.cacheJid.get(telefone);
    const candidatos = [telefone];
    const br = /^55(\d{2})(9?)(\d{8})$/.exec(telefone);
    if (br) candidatos.push(br[2] ? `55${br[1]}${br[3]}` : `55${br[1]}9${br[3]}`);

    for (const numero of candidatos) {
      let res;
      try {
        [res] = (await comLimite(this.sock.onWhatsApp(numero), 20_000, 'consultar o número')) ?? [];
      } catch (e) {
        // A consulta travou ou falhou: tenta mandar direto para o número digitado.
        registrar(`  ⚠️  não consegui consultar +${numero} (${e.message}); vou tentar enviar direto`);
        return `${telefone}@s.whatsapp.net`;
      }
      if (res?.exists) {
        this.cacheJid.set(telefone, res.jid);
        return res.jid;
      }
    }
    return null;
  }

  /** true/false se o número tem WhatsApp; null se não deu para saber. */
  async temWhatsApp(telefone) {
    if (this.estado !== 'conectado') return null;
    try {
      return !!(await this.#resolverJid(telefone));
    } catch {
      return null;
    }
  }

  /**
   * Apaga para todos uma mensagem enviada (ex.: foi para o número errado).
   * O WhatsApp só permite isso por cerca de 2 dias depois do envio.
   */
  async apagar({ msgId, jid, telefone }) {
    if (this.estado !== 'conectado') throw new Error('WhatsApp não está conectado');
    // Mensagens antigas não guardaram a conversa: descobre pelo número (trata o 9º dígito).
    const destino = jid || (await this.#resolverJid(telefone)) || `${telefone}@s.whatsapp.net`;
    registrar(`🗑️  apagando mensagem enviada para +${telefone}...`);
    await comLimite(
      this.sock.sendMessage(destino, { delete: { remoteJid: destino, fromMe: true, id: msgId } }),
      30_000,
      'apagar a mensagem'
    );
    registrar('  ✅ apagada para todos');
  }

  /** Envia texto. Retorna o ID da mensagem. */
  async enviar(telefone, texto) {
    if (this.estado !== 'conectado') throw new Error('WhatsApp não está conectado');
    registrar(`📤 enviando para +${telefone}...`);
    const jid = await this.#resolverJid(telefone);
    if (!jid) throw new Error('Este número não tem WhatsApp');
    const msg = await comLimite(this.sock.sendMessage(jid, { text: texto }), 45_000, 'enviar a mensagem');
    if (msg?.key?.id) this.mensagens.set(msg.key.id, msg.message);
    if (msg?.key?.id) this.jidPorMsg.set(msg.key.id, jid);
    registrar(`  ✅ enviada para +${telefone}`);
    return msg?.key?.id ?? null;
  }
}

function registrar(texto) {
  console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${texto}`);
}

/** Rejeita se a promessa não terminar no tempo (o Baileys às vezes trava sem dar erro). */
function comLimite(promessa, ms, oQue) {
  let timer;
  const limite = new Promise((_, rejeitar) => {
    timer = setTimeout(
      () => rejeitar(new Error(`Demorou demais para ${oQue}. Confira no WhatsApp se chegou antes de reenviar.`)),
      ms
    );
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));
}

/**
 * Versão de mentira para testar o sistema sem celular (WHATSAPP_FAKE=1).
 * Mostra as mensagens no terminal e simula a entrega.
 */
export class WhatsAppFake extends EventEmitter {
  constructor() {
    super();
    this.estado = 'conectado';
    this.numero = '5500000000000';
    this.enviadas = [];
  }
  info() {
    return { estado: this.estado, qr: null, numero: this.numero, fake: true };
  }
  async iniciar() {}
  async sair() {}
  async temWhatsApp(telefone) {
    return !telefone.endsWith('0000');
  }
  async apagar({ msgId, telefone }) {
    this.apagadas = [...(this.apagadas || []), { msgId, telefone }];
    console.log(`[WhatsApp FAKE] apagada para todos a mensagem ${msgId} (+${telefone})`);
  }
  async enviar(telefone, texto) {
    if (telefone.endsWith('0000')) throw new Error('Este número não tem WhatsApp');
    const msgId = `fake-${this.enviadas.length + 1}`;
    this.enviadas.push({ telefone, texto, msgId });
    console.log(`\n[WhatsApp FAKE] para +${telefone}:\n${texto}\n`);
    setTimeout(() => this.emit('recibo', { msgId, status: 'entregue' }), 500);
    return msgId;
  }
}
