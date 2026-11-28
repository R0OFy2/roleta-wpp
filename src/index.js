import { serve } from '@hono/node-server';
import { abrirBanco } from './db.js';
import { WhatsApp, WhatsAppFake } from './whatsapp.js';
import { Servico } from './servico.js';
import { criarApp } from './app.js';

if (!process.env.ADMIN_SENHA) {
  console.error('\n❌ Falta a senha do painel.\n   Copie o arquivo .env.example para .env e preencha ADMIN_SENHA.\n');
  process.exit(1);
}

const pastaDados = process.env.PASTA_DADOS || './dados';
const porta = Number(process.env.PORTA || 3000);
const fake = process.env.WHATSAPP_FAKE === '1';

const db = abrirBanco(`${pastaDados}/roleta.db`);
const whatsapp = fake ? new WhatsAppFake() : new WhatsApp({ pastaSessao: `${pastaDados}/sessao-whatsapp` });
const servico = new Servico({
  db,
  whatsapp,
  intervaloMs: [Number(process.env.INTERVALO_MIN_MS ?? 3000), Number(process.env.INTERVALO_MAX_MS ?? 8000)],
});
const app = criarApp({ servico, whatsapp, senha: process.env.ADMIN_SENHA, segredo: process.env.SEGREDO_SESSAO });

await whatsapp.iniciar();
serve({ fetch: app.fetch, port: porta, hostname: process.env.HOST || '0.0.0.0' }, () => {
  console.log(`🎁 Roleta rodando em http://localhost:${porta}${fake ? ' (WhatsApp FAKE)' : ''}`);
});
