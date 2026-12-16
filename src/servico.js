import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { transacao } from './db.js';
import { chaveNome, limparNome, normalizarTelefone } from './normaliza.js';
import { sortear, ErroSorteio } from './sorteio.js';
import { montarMensagem } from './mensagem.js';

/** Erro causado por dados inválidos: vira resposta 400 com a mensagem para o usuário. */
export class ErroUsuario extends Error {}

const ORDEM_STATUS = { enviado: 1, entregue: 2, lido: 3 };
const LIMITE_PARTICIPANTES = 300;

/** Data/hora local no formato do campo datetime-local: "2026-12-20T20:00". */
export function agoraLocal(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

/**
 * Regras do sistema. Os pares sorteados NUNCA saem daqui para a tela do organizador:
 * só são usados para montar a mensagem enviada ao WhatsApp de cada participante.
 */
export class Servico {
  constructor({ db, whatsapp, intervaloMs = [3000, 8000] }) {
    this.db = db;
    this.wa = whatsapp;
    this.intervaloMs = intervaloMs;
    this.enviando = new Set(); // grupos com envio em andamento

    whatsapp.on('recibo', ({ msgId, status }) => {
      const p = db.prepare('SELECT id, status FROM participantes WHERE msg_id = ?').get(msgId);
      if (p && (ORDEM_STATUS[status] ?? 0) > (ORDEM_STATUS[p.status] ?? 0)) {
        db.prepare('UPDATE participantes SET status = ? WHERE id = ?').run(status, p.id);
      }
    });
  }

  // ---------- Grupos ----------

  listarGrupos() {
    return this.db
      .prepare(
        `SELECT g.id, g.nome, g.data_evento, g.sorteado_em, g.sortear_em, g.inscricoes_abertas,
                COUNT(p.id) AS participantes,
                SUM(p.status IN ('enviado','entregue','lido')) AS enviados
           FROM grupos g LEFT JOIN participantes p ON p.grupo_id = g.id
          GROUP BY g.id ORDER BY g.criado_em DESC`
      )
      .all();
  }

  criarGrupo(dados) {
    const nome = limparNome(dados.nome);
    if (!nome) throw new ErroUsuario('Dê um nome para o amigo oculto.');
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO grupos (id, nome, data_evento, valor, mensagem, evitar_mesmo_numero)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        nome,
        dados.dataEvento || null,
        limparNome(dados.valor) || null,
        dados.mensagem || null,
        dados.evitarMesmoNumero === false ? 0 : 1
      );
    return this.obterGrupo(id);
  }

  #grupo(id) {
    const g = this.db.prepare('SELECT * FROM grupos WHERE id = ?').get(id);
    if (!g) throw new ErroUsuario('Grupo não encontrado.');
    return g;
  }

  obterGrupo(id) {
    const g = this.#grupo(id);
    const participantes = this.db
      .prepare(
        `SELECT id, nome, telefone, status, erro, enviado_em
           FROM participantes WHERE grupo_id = ? ORDER BY nome COLLATE NOCASE`
      )
      .all(id);
    const restricoes = this.db
      .prepare(
        `SELECT r.de_id AS deId, r.para_id AS paraId
           FROM restricoes r WHERE r.grupo_id = ?`
      )
      .all(id);
    const paresFixos = this.db
      .prepare('SELECT de_id AS deId, para_id AS paraId FROM pares_fixos WHERE grupo_id = ?')
      .all(id);
    return {
      id: g.id,
      nome: g.nome,
      dataEvento: g.data_evento,
      valor: g.valor,
      mensagem: g.mensagem,
      evitarMesmoNumero: !!g.evitar_mesmo_numero,
      sorteadoEm: g.sorteado_em,
      conviteToken: g.convite_token,
      inscricoesAbertas: !!g.inscricoes_abertas,
      sortearEm: g.sortear_em,
      agendamentoErro: g.agendamento_erro,
      enviando: this.enviando.has(id),
      participantes,
      restricoes,
      paresFixos,
    };
  }

  atualizarGrupo(id, dados) {
    const g = this.#grupo(id);
    const nome = dados.nome !== undefined ? limparNome(dados.nome) : g.nome;
    if (!nome) throw new ErroUsuario('Dê um nome para o amigo oculto.');
    this.db
      .prepare(
        `UPDATE grupos SET nome = ?, data_evento = ?, valor = ?, mensagem = ?, evitar_mesmo_numero = ?
          WHERE id = ?`
      )
      .run(
        nome,
        dados.dataEvento !== undefined ? dados.dataEvento || null : g.data_evento,
        dados.valor !== undefined ? limparNome(dados.valor) || null : g.valor,
        dados.mensagem !== undefined ? dados.mensagem || null : g.mensagem,
        dados.evitarMesmoNumero !== undefined ? (dados.evitarMesmoNumero ? 1 : 0) : g.evitar_mesmo_numero,
        id
      );
    return this.obterGrupo(id);
  }

  excluirGrupo(id) {
    this.#grupo(id);
    this.db.prepare('DELETE FROM grupos WHERE id = ?').run(id);
  }

  // ---------- Participantes ----------

  #exigirNaoSorteado(g) {
    if (g.sorteado_em) {
      throw new ErroUsuario('O sorteio já foi feito. Desfaça o sorteio para mudar os participantes.');
    }
  }

  #validarNome(grupoId, nome, ignorarId = null) {
    const limpo = limparNome(nome);
    if (!limpo) throw new ErroUsuario('Informe o nome.');
    const chave = chaveNome(limpo);
    const existe = this.db
      .prepare('SELECT nome FROM participantes WHERE grupo_id = ? AND nome_chave = ? AND id IS NOT ?')
      .get(grupoId, chave, ignorarId);
    if (existe) {
      throw new ErroUsuario(
        `Já existe "${existe.nome}" no grupo. Use um nome diferente (ex.: "${existe.nome} Silva" ou "${existe.nome} Jr.").`
      );
    }
    return { limpo, chave };
  }

  #validarTelefone(telefone) {
    const t = normalizarTelefone(telefone);
    if (!t) throw new ErroUsuario('Telefone inválido. Use DDD + número, ex.: (11) 99999-9999.');
    return t;
  }

  adicionarParticipante(grupoId, { nome, telefone }) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    const { limpo, chave } = this.#validarNome(grupoId, nome);
    const tel = this.#validarTelefone(telefone);
    this.#inserirParticipante(grupoId, limpo, chave, tel);
    return this.obterGrupo(grupoId);
  }

  #inserirParticipante(grupoId, nome, chave, telefone) {
    const total = this.db.prepare('SELECT COUNT(*) AS n FROM participantes WHERE grupo_id = ?').get(grupoId).n;
    if (total >= LIMITE_PARTICIPANTES) throw new ErroUsuario('O grupo atingiu o limite de participantes.');
    try {
      this.db
        .prepare('INSERT INTO participantes (id, grupo_id, nome, nome_chave, telefone) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), grupoId, nome, chave, telefone);
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new ErroUsuario(`Já existe "${nome}" no grupo. Use um nome diferente.`);
      throw e;
    }
  }

  /** O nome só muda antes do sorteio; o telefone pode ser corrigido depois (e reenviado). */
  editarParticipante(grupoId, pid, { nome, telefone }) {
    const g = this.#grupo(grupoId);
    const p = this.#participante(grupoId, pid);
    if (nome !== undefined && limparNome(nome) !== p.nome) {
      this.#exigirNaoSorteado(g);
      const { limpo, chave } = this.#validarNome(grupoId, nome, pid);
      this.db.prepare('UPDATE participantes SET nome = ?, nome_chave = ? WHERE id = ?').run(limpo, chave, pid);
    }
    if (telefone !== undefined) {
      const tel = this.#validarTelefone(telefone);
      if (tel !== p.telefone) {
        this.db.prepare('UPDATE participantes SET telefone = ? WHERE id = ?').run(tel, pid);
      }
    }
    return this.obterGrupo(grupoId);
  }

  removerParticipante(grupoId, pid) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    this.#participante(grupoId, pid);
    this.db.prepare('DELETE FROM participantes WHERE id = ?').run(pid);
    return this.obterGrupo(grupoId);
  }

  #participante(grupoId, pid) {
    const p = this.db.prepare('SELECT * FROM participantes WHERE id = ? AND grupo_id = ?').get(pid, grupoId);
    if (!p) throw new ErroUsuario('Participante não encontrado.');
    return p;
  }

  // ---------- Restrições ----------

  adicionarRestricao(grupoId, { deId, paraId, mutua = true }) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    this.#participante(grupoId, deId);
    this.#participante(grupoId, paraId);
    if (deId === paraId) throw new ErroUsuario('Escolha duas pessoas diferentes.');
    const ins = this.db.prepare('INSERT OR IGNORE INTO restricoes (grupo_id, de_id, para_id) VALUES (?, ?, ?)');
    ins.run(grupoId, deId, paraId);
    if (mutua) ins.run(grupoId, paraId, deId);
    return this.obterGrupo(grupoId);
  }

  removerRestricao(grupoId, { deId, paraId }) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    this.db.prepare('DELETE FROM restricoes WHERE grupo_id = ? AND de_id = ? AND para_id = ?').run(grupoId, deId, paraId);
    return this.obterGrupo(grupoId);
  }

  // ---------- Pares definidos pelo organizador ----------

  /** "deId tira paraId" com certeza. Substitui o par que deId já tivesse. */
  definirPar(grupoId, { deId, paraId }) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    const de = this.#participante(grupoId, deId);
    const para = this.#participante(grupoId, paraId);
    if (deId === paraId) throw new ErroUsuario('A pessoa não pode tirar ela mesma.');
    const outro = this.db
      .prepare('SELECT de_id FROM pares_fixos WHERE grupo_id = ? AND para_id = ? AND de_id <> ?')
      .get(grupoId, paraId, deId);
    if (outro) {
      const nome = this.db.prepare('SELECT nome FROM participantes WHERE id = ?').get(outro.de_id).nome;
      throw new ErroUsuario(`${para.nome} já está definido para ${nome}. Remova esse par antes.`);
    }
    this.db
      .prepare(
        `INSERT INTO pares_fixos (grupo_id, de_id, para_id) VALUES (?, ?, ?)
         ON CONFLICT (grupo_id, de_id) DO UPDATE SET para_id = excluded.para_id`
      )
      .run(grupoId, de.id, para.id);
    return this.obterGrupo(grupoId);
  }

  removerPar(grupoId, { deId }) {
    this.#exigirNaoSorteado(this.#grupo(grupoId));
    this.db.prepare('DELETE FROM pares_fixos WHERE grupo_id = ? AND de_id = ?').run(grupoId, deId);
    return this.obterGrupo(grupoId);
  }

  // ---------- Link de inscrição ----------

  /** Abre/fecha as inscrições pelo link. novoLink=true troca o endereço (o antigo para de funcionar). */
  configurarConvite(grupoId, { aberto, novoLink = false }) {
    const g = this.#grupo(grupoId);
    if (aberto) this.#exigirNaoSorteado(g);
    const token = !g.convite_token || novoLink ? randomBytes(9).toString('base64url') : g.convite_token;
    this.db
      .prepare('UPDATE grupos SET convite_token = ?, inscricoes_abertas = ? WHERE id = ?')
      .run(token, aberto ? 1 : 0, grupoId);
    return this.obterGrupo(grupoId);
  }

  #grupoPorConvite(token) {
    const g = token && this.db.prepare('SELECT * FROM grupos WHERE convite_token = ?').get(token);
    if (!g) throw new ErroUsuario('Link de inscrição inválido. Peça um novo link para quem organizou.');
    return g;
  }

  /** Dados públicos do convite. Nunca inclui telefones nem pares. */
  infoConvite(token) {
    const g = this.#grupoPorConvite(token);
    const nomes = this.db
      .prepare('SELECT nome FROM participantes WHERE grupo_id = ? ORDER BY nome COLLATE NOCASE')
      .all(g.id)
      .map((p) => p.nome);
    return {
      nome: g.nome,
      dataEvento: g.data_evento,
      valor: g.valor,
      sortearEm: g.sortear_em,
      aberto: !!g.inscricoes_abertas && !g.sorteado_em,
      sorteado: !!g.sorteado_em,
      participantes: nomes,
    };
  }

  /** Inscrição feita pela própria pessoa no link. */
  async inscrever(token, { nome, telefone }) {
    let g = this.#grupoPorConvite(token);
    if (g.sorteado_em) throw new ErroUsuario('O sorteio já foi feito, as inscrições estão encerradas.');
    if (!g.inscricoes_abertas) throw new ErroUsuario('As inscrições estão fechadas.');
    const { limpo } = this.#validarNome(g.id, nome);
    const tel = this.#validarTelefone(telefone);

    // Confere se o número tem WhatsApp (se a consulta falhar, aceita mesmo assim).
    if (this.wa.estado === 'conectado' && this.wa.temWhatsApp) {
      if ((await this.wa.temWhatsApp(tel)) === false) {
        throw new ErroUsuario('Esse número não tem WhatsApp. Confira o DDD e o número.');
      }
    }

    // Revalida depois da consulta: o sorteio pode ter acontecido nesse meio-tempo.
    g = this.#grupoPorConvite(token);
    if (g.sorteado_em || !g.inscricoes_abertas) throw new ErroUsuario('As inscrições acabaram de ser encerradas.');
    const { chave } = this.#validarNome(g.id, limpo);
    this.#inserirParticipante(g.id, limpo, chave, tel);
    return { ...this.infoConvite(token), inscrito: limpo };
  }

  // ---------- Sorteio agendado ----------

  /** sortearEm: "AAAA-MM-DDTHH:MM" (horário do computador onde o sistema roda) ou null para cancelar. */
  agendar(grupoId, { sortearEm }) {
    const g = this.#grupo(grupoId);
    this.#exigirNaoSorteado(g);
    if (sortearEm) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(sortearEm)) throw new ErroUsuario('Data e hora inválidas.');
      if (sortearEm <= agoraLocal()) throw new ErroUsuario('Escolha uma data e hora no futuro.');
    }
    this.db
      .prepare('UPDATE grupos SET sortear_em = ?, agendamento_erro = NULL WHERE id = ?')
      .run(sortearEm || null, grupoId);
    return this.obterGrupo(grupoId);
  }

  /**
   * Chamado a cada 30 s: sorteia os grupos cujo horário chegou. Se não der (ex.: WhatsApp
   * desconectado), guarda o motivo para o painel e tenta de novo na próxima rodada.
   */
  verificarAgendamentos(agora = agoraLocal()) {
    const vencidos = this.db
      .prepare('SELECT id, nome FROM grupos WHERE sortear_em IS NOT NULL AND sorteado_em IS NULL AND sortear_em <= ?')
      .all(agora);
    for (const g of vencidos) {
      try {
        this.sortear(g.id);
        console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ⏰ Sorteio agendado de "${g.nome}" realizado!`);
      } catch (e) {
        const motivo = e instanceof ErroUsuario ? e.message : 'Erro inesperado.';
        this.db.prepare('UPDATE grupos SET agendamento_erro = ? WHERE id = ?').run(motivo, g.id);
        if (!(e instanceof ErroUsuario)) console.error(e);
      }
    }
  }

  // ---------- Sorteio e envio ----------

  sortear(grupoId) {
    const g = this.#grupo(grupoId);
    this.#exigirNaoSorteado(g);
    if (this.wa.estado !== 'conectado') {
      throw new ErroUsuario('Conecte o WhatsApp (leia o QR Code) antes de sortear.');
    }
    const participantes = this.db.prepare('SELECT id, telefone FROM participantes WHERE grupo_id = ?').all(grupoId);
    const restricoes = this.db
      .prepare('SELECT de_id AS deId, para_id AS paraId FROM restricoes WHERE grupo_id = ?')
      .all(grupoId);

    let pares;
    try {
      const fixos = this.db
        .prepare('SELECT de_id AS deId, para_id AS paraId FROM pares_fixos WHERE grupo_id = ?')
        .all(grupoId);
      pares = sortear(participantes, restricoes, { evitarMesmoNumero: !!g.evitar_mesmo_numero, fixos });
    } catch (e) {
      if (e instanceof ErroSorteio) {
        const dica = g.evitar_mesmo_numero
          ? ' Dica: a opção "quem divide o mesmo número não se tira" também conta como restrição.'
          : '';
        throw new ErroUsuario(e.message + dica);
      }
      throw e;
    }

    transacao(this.db, () => {
      const upd = this.db.prepare(
        `UPDATE participantes SET sorteado_id = ?, status = 'pendente', erro = NULL, msg_id = NULL, enviado_em = NULL
          WHERE id = ?`
      );
      for (const [de, para] of pares) upd.run(para, de);
      this.db
        .prepare(`UPDATE grupos SET sorteado_em = datetime('now'), inscricoes_abertas = 0, agendamento_erro = NULL WHERE id = ?`)
        .run(grupoId);
    });

    this.processarFila(grupoId);
    return this.obterGrupo(grupoId);
  }

  desfazerSorteio(grupoId) {
    this.#grupo(grupoId);
    if (this.enviando.has(grupoId)) throw new ErroUsuario('Aguarde o envio terminar.');
    transacao(this.db, () => {
      this.db
        .prepare(
          `UPDATE participantes SET sorteado_id = NULL, status = 'pendente', erro = NULL, msg_id = NULL, enviado_em = NULL
            WHERE grupo_id = ?`
        )
        .run(grupoId);
      this.db.prepare('UPDATE grupos SET sorteado_em = NULL WHERE id = ?').run(grupoId);
    });
    return this.obterGrupo(grupoId);
  }

  /**
   * Número errado depois do sorteio: apaga para todos a mensagem que foi para o número
   * errado (se tiver saído) e manda de novo, com o MESMO amigo, para o número certo.
   * Retorna o grupo e `apagada`: true (apagou), false (não conseguiu) ou null (não havia o que apagar).
   */
  async corrigirTelefone(grupoId, pid, { telefone }) {
    const g = this.#grupo(grupoId);
    if (!g.sorteado_em) throw new ErroUsuario('O sorteio ainda não foi feito: use "Editar".');
    if (this.wa.estado !== 'conectado') throw new ErroUsuario('Conecte o WhatsApp antes de corrigir.');
    if (this.enviando.has(grupoId)) throw new ErroUsuario('Aguarde o envio terminar.');
    const p = this.#participante(grupoId, pid);
    const tel = this.#validarTelefone(telefone);

    let apagada = null;
    let erroApagar = null;
    if (p.msg_id && ['enviado', 'entregue', 'lido'].includes(p.status)) {
      try {
        await this.wa.apagar({ msgId: p.msg_id, jid: p.msg_jid, telefone: p.telefone });
        apagada = true;
      } catch (e) {
        apagada = false;
        erroApagar = e.message;
      }
    }
    this.db
      .prepare(
        `UPDATE participantes SET telefone = ?, status = 'pendente', erro = NULL, msg_id = NULL, msg_jid = NULL, enviado_em = NULL
          WHERE id = ?`
      )
      .run(tel, pid);
    this.processarFila(grupoId);
    return { ...this.obterGrupo(grupoId), apagada, erroApagar };
  }

  /** Lista de quem tirou quem. Só aparece quando o organizador pede, depois do sorteio. */
  resultado(grupoId) {
    const g = this.#grupo(grupoId);
    if (!g.sorteado_em) throw new ErroUsuario('O sorteio ainda não foi feito.');
    return this.db
      .prepare(
        `SELECT p.nome, s.nome AS amigo, p.status
           FROM participantes p LEFT JOIN participantes s ON s.id = p.sorteado_id
          WHERE p.grupo_id = ? ORDER BY p.nome COLLATE NOCASE`
      )
      .all(grupoId);
  }

  /** Reenvia para um participante (pid) ou para todos que falharam. */
  reenviar(grupoId, pid = null) {
    const g = this.#grupo(grupoId);
    if (!g.sorteado_em) throw new ErroUsuario('O sorteio ainda não foi feito.');
    if (this.wa.estado !== 'conectado') throw new ErroUsuario('Conecte o WhatsApp antes de reenviar.');
    if (pid) {
      this.#participante(grupoId, pid);
      this.db.prepare(`UPDATE participantes SET status = 'pendente', erro = NULL WHERE id = ?`).run(pid);
    } else {
      this.db.prepare(`UPDATE participantes SET status = 'pendente', erro = NULL WHERE grupo_id = ? AND status = 'falhou'`).run(grupoId);
    }
    this.processarFila(grupoId);
    return this.obterGrupo(grupoId);
  }

  /**
   * Envia as mensagens pendentes uma por uma, com um intervalo aleatório entre elas
   * (fica mais natural para o WhatsApp). Retorna uma Promise que termina com a fila.
   */
  processarFila(grupoId) {
    if (this.enviando.has(grupoId)) return this.filaAtual;
    this.enviando.add(grupoId);
    this.filaAtual = this.#loopEnvio(grupoId).finally(() => this.enviando.delete(grupoId));
    return this.filaAtual;
  }

  async #loopEnvio(grupoId) {
    const proximo = this.db.prepare(
      `SELECT p.id, p.nome, p.telefone, s.nome AS amigo
         FROM participantes p JOIN participantes s ON s.id = p.sorteado_id
        WHERE p.grupo_id = ? AND p.status = 'pendente'
        ORDER BY p.nome COLLATE NOCASE LIMIT 1`
    );
    let primeira = true;
    for (;;) {
      const p = proximo.get(grupoId);
      if (!p) return;
      const g = this.db.prepare('SELECT * FROM grupos WHERE id = ?').get(grupoId);
      if (!g?.sorteado_em) return; // sorteio desfeito ou grupo excluído

      if (!primeira) {
        const [min, max] = this.intervaloMs;
        await esperar(min + Math.random() * (max - min));
      }
      primeira = false;

      this.db.prepare(`UPDATE participantes SET status = 'enviando' WHERE id = ?`).run(p.id);
      const texto = montarMensagem(g.mensagem, {
        nome: p.nome,
        amigo: p.amigo,
        grupo: g.nome,
        data: g.data_evento,
        valor: g.valor,
      });
      try {
        const msgId = await this.wa.enviar(p.telefone, texto);
        this.db
          .prepare(
            `UPDATE participantes SET status = 'enviado', msg_id = ?, msg_jid = ?, erro = NULL, enviado_em = datetime('now') WHERE id = ?`
          )
          .run(msgId, this.wa.jidPorMsg?.get(msgId) ?? null, p.id);
      } catch (e) {
        if (this.wa.estado !== 'conectado') {
          // Caiu a conexão: para a fila. Os demais continuam "pendente" e o organizador
          // clica em "Reenviar / retomar" quando o WhatsApp reconectar.
          this.db.prepare(`UPDATE participantes SET status = 'falhou', erro = ? WHERE id = ?`).run('WhatsApp desconectou durante o envio', p.id);
          return;
        }
        this.db.prepare(`UPDATE participantes SET status = 'falhou', erro = ? WHERE id = ?`).run(e.message, p.id);
      }
    }
  }
}
