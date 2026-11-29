import { serve } from '@hono/node-server';
import { networkInterfaces } from 'node:os';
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
const app = criarApp({
  servico,
  whatsapp,
  senha: process.env.ADMIN_SENHA,
  segredo: process.env.SEGREDO_SESSAO,
  urlPublica: process.env.URL_PUBLICA?.replace(/\/+$/, '') || null,
});

// Sorteios agendados: confere a cada 30 segundos.
setInterval(() => servico.verificarAgendamentos(), 30_000);
setTimeout(() => servico.verificarAgendamentos(), 5_000);

await whatsapp.iniciar();
/** Endereços do PC na rede local, para abrir o painel no celular (mesmo Wi-Fi). */
function enderecosRede() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${porta}`);
}

serve({ fetch: app.fetch, port: porta, hostname: process.env.HOST || '0.0.0.0' }, () => {
  console.log(`\n🎄 Roleta do Amigo Oculto rodando!${fake ? ' (modo de teste: WhatsApp de mentira)' : ''}\n`);
  console.log(`   Neste computador:  http://localhost:${porta}`);
  for (const e of enderecosRede()) console.log(`   No celular (mesmo Wi-Fi):  ${e}`);
  console.log('\n   Deixe esta janela aberta até todas as mensagens serem enviadas.\n');
});
