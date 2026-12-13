import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function abrirBanco(caminho) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS grupos (
      id                  TEXT PRIMARY KEY,
      nome                TEXT NOT NULL,
      data_evento         TEXT,
      valor               TEXT,
      mensagem            TEXT,
      evitar_mesmo_numero INTEGER NOT NULL DEFAULT 1,
      sorteado_em         TEXT,
      criado_em           TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS participantes (
      id          TEXT PRIMARY KEY,
      grupo_id    TEXT NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
      nome        TEXT NOT NULL,
      nome_chave  TEXT NOT NULL,
      telefone    TEXT NOT NULL,
      sorteado_id TEXT,
      -- pendente | enviando | enviado | entregue | lido | falhou
      status      TEXT NOT NULL DEFAULT 'pendente',
      erro        TEXT,
      msg_id      TEXT,
      enviado_em  TEXT,
      UNIQUE (grupo_id, nome_chave)
    );
    CREATE INDEX IF NOT EXISTS idx_part_msg ON participantes(msg_id);

    -- Pares escolhidos pelo organizador: cada pessoa tem no máximo um par fixo dando e um recebendo.
    CREATE TABLE IF NOT EXISTS pares_fixos (
      grupo_id TEXT NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
      de_id    TEXT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
      para_id  TEXT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
      PRIMARY KEY (grupo_id, de_id),
      UNIQUE (grupo_id, para_id)
    );

    CREATE TABLE IF NOT EXISTS restricoes (
      grupo_id TEXT NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
      de_id    TEXT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
      para_id  TEXT NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
      PRIMARY KEY (grupo_id, de_id, para_id)
    );
  `);
  // Colunas novas (bancos criados antes desta versão ganham as colunas sem perder dados).
  const colunas = new Set(db.prepare('PRAGMA table_info(grupos)').all().map((c) => c.name));
  const novas = {
    convite_token: 'TEXT',
    inscricoes_abertas: 'INTEGER NOT NULL DEFAULT 0',
    sortear_em: 'TEXT', // data/hora local "AAAA-MM-DDTHH:MM" do sorteio automático
    agendamento_erro: 'TEXT',
  };
  for (const [nome, tipo] of Object.entries(novas)) {
    if (!colunas.has(nome)) db.exec(`ALTER TABLE grupos ADD COLUMN ${nome} ${tipo}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_grupo_convite ON grupos(convite_token)');
  const colsPart = new Set(db.prepare('PRAGMA table_info(participantes)').all().map((c) => c.name));
  if (!colsPart.has('msg_jid')) db.exec('ALTER TABLE participantes ADD COLUMN msg_jid TEXT');

  // Se o servidor caiu no meio do envio, volta para a fila.
  db.exec(`UPDATE participantes SET status = 'pendente' WHERE status = 'enviando'`);
  return db;
}

export function transacao(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
