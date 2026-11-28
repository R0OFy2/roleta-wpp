import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { transacao } from './db.js';
import { chaveNome, limparNome, normalizarTelefone } from './normaliza.js';
import { sortear, ErroSorteio } from './sorteio.js';
import { montarMensagem } from './mensagem.js';

/** Erro causado por dados inválidos: vira resposta 400 com a mensagem para o usuário. */
export class ErroUsuario extends Error {}

const ORDEM_STATUS = { enviado: 1, entregue: 2, lido: 3 };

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
        `SELECT g.id, g.nome, g.data_evento, g.sorteado_em,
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
    return {
      id: g.id,
      nome: g.nome,
      dataEvento: g.data_evento,
      valor: g.valor,
      mensagem: g.mensagem,
      evitarMesmoNumero: !!g.evitar_mesmo_numero,
      sorteadoEm: g.sorteado_em,
      enviando: this.enviando.has(id),
      participantes,
      restricoes,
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
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO participantes (id, grupo_id, nome, nome_chave, telefone) VALUES (?, ?, ?, ?, ?)')
      .run(id, grupoId, limpo, chave, tel);
    return this.obterGrupo(grupoId);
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
      pares = sortear(participantes, restricoes, { evitarMesmoNumero: !!g.evitar_mesmo_numero });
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
      this.db.prepare(`UPDATE grupos SET sorteado_em = datetime('now') WHERE id = ?`).run(grupoId);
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
          .prepare(`UPDATE participantes SET status = 'enviado', msg_id = ?, erro = NULL, enviado_em = datetime('now') WHERE id = ?`)
          .run(msgId, p.id);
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
