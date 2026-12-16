import { Hono } from 'hono';
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie';
import { serveStatic } from '@hono/node-server/serve-static';
import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { ErroUsuario } from './servico.js';
import { MENSAGEM_PADRAO, montarMensagem } from './mensagem.js';

const COOKIE = 'roleta_sessao';
const hash = (s) => createHash('sha256').update(s).digest();

export function criarApp({ servico, whatsapp, senha, segredo, urlPublica = null }) {
  if (!senha) throw new Error('Defina ADMIN_SENHA');
  const segredoCookie = segredo || hash('roleta:' + senha).toString('hex');
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ErroUsuario) return c.json({ erro: err.message }, 400);
    console.error(err);
    return c.json({ erro: 'Erro inesperado no servidor.' }, 500);
  });

  // ---------- Página pública de inscrição (sem login) ----------

  const tentativas = new Map(); // ip -> horários das últimas inscrições
  const ipDe = (c) =>
    c.req.header('x-forwarded-for')?.split(',')[0].trim() || c.env?.incoming?.socket?.remoteAddress || '?';

  app.get('/c/:token', async (c) => c.html(await readFile(new URL('../public/convite.html', import.meta.url), 'utf8')));
  app.get('/publico/convite/:token', (c) => c.json(servico.infoConvite(c.req.param('token'))));
  app.post('/publico/convite/:token', async (c) => {
    const ip = ipDe(c);
    const agora = Date.now();
    const recentes = (tentativas.get(ip) || []).filter((t) => agora - t < 10 * 60_000);
    if (recentes.length >= 20) {
      return c.json({ erro: 'Muitas inscrições seguidas. Espere alguns minutos e tente de novo.' }, 429);
    }
    tentativas.set(ip, [...recentes, agora]);
    const dados = await c.req.json().catch(() => ({}));
    return c.json(await servico.inscrever(c.req.param('token'), { nome: dados.nome, telefone: dados.telefone }));
  });

  // ---------- Login ----------

  app.post('/api/login', async (c) => {
    const { senha: tentativa } = await c.req.json().catch(() => ({}));
    if (!timingSafeEqual(hash(String(tentativa ?? '')), hash(senha))) {
      await esperar(1000); // atrasa tentativas de adivinhar a senha
      return c.json({ erro: 'Senha incorreta.' }, 401);
    }
    const https = c.req.header('x-forwarded-proto') === 'https' || c.req.url.startsWith('https');
    await setSignedCookie(c, COOKIE, 'ok', segredoCookie, {
      httpOnly: true,
      sameSite: 'Strict',
      secure: https,
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    return c.json({ ok: true });
  });

  app.post('/api/logout', (c) => {
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.use('/api/*', async (c, next) => {
    if ((await getSignedCookie(c, segredoCookie, COOKIE)) !== 'ok') {
      return c.json({ erro: 'Faça login.' }, 401);
    }
    await next();
  });

  // ---------- WhatsApp ----------

  app.get('/api/whatsapp', (c) => c.json(whatsapp.info()));
  app.post('/api/whatsapp/sair', async (c) => {
    await whatsapp.sair();
    return c.json({ ok: true });
  });

  // ---------- Grupos ----------

  const corpo = (c) => c.req.json().catch(() => ({}));

  app.get('/api/config', (c) => c.json({ urlPublica }));
  app.get('/api/mensagem-padrao', (c) => c.json({ mensagem: MENSAGEM_PADRAO }));
  app.post('/api/previa', async (c) => {
    const { mensagem, nome, grupo, dataEvento, valor } = await corpo(c);
    return c.json({
      texto: montarMensagem(mensagem, { nome: nome || 'Maria', amigo: 'João', grupo, data: dataEvento, valor }),
    });
  });

  app.get('/api/grupos', (c) => c.json(servico.listarGrupos()));
  app.post('/api/grupos', async (c) => c.json(servico.criarGrupo(await corpo(c))));
  app.get('/api/grupos/:id', (c) => c.json(servico.obterGrupo(c.req.param('id'))));
  app.put('/api/grupos/:id', async (c) => c.json(servico.atualizarGrupo(c.req.param('id'), await corpo(c))));
  app.delete('/api/grupos/:id', (c) => {
    servico.excluirGrupo(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/api/grupos/:id/participantes', async (c) =>
    c.json(servico.adicionarParticipante(c.req.param('id'), await corpo(c)))
  );
  app.put('/api/grupos/:id/participantes/:pid', async (c) =>
    c.json(servico.editarParticipante(c.req.param('id'), c.req.param('pid'), await corpo(c)))
  );
  app.delete('/api/grupos/:id/participantes/:pid', (c) =>
    c.json(servico.removerParticipante(c.req.param('id'), c.req.param('pid')))
  );

  app.post('/api/grupos/:id/restricoes', async (c) =>
    c.json(servico.adicionarRestricao(c.req.param('id'), await corpo(c)))
  );
  app.delete('/api/grupos/:id/restricoes', async (c) =>
    c.json(servico.removerRestricao(c.req.param('id'), await corpo(c)))
  );

  app.put('/api/grupos/:id/convite', async (c) => c.json(servico.configurarConvite(c.req.param('id'), await corpo(c))));
  app.put('/api/grupos/:id/agendamento', async (c) => c.json(servico.agendar(c.req.param('id'), await corpo(c))));
  app.post('/api/grupos/:id/pares', async (c) => c.json(servico.definirPar(c.req.param('id'), await corpo(c))));
  app.delete('/api/grupos/:id/pares', async (c) => c.json(servico.removerPar(c.req.param('id'), await corpo(c))));
  app.post('/api/grupos/:id/sortear', (c) => c.json(servico.sortear(c.req.param('id'))));
  app.post('/api/grupos/:id/desfazer', (c) => c.json(servico.desfazerSorteio(c.req.param('id'))));
  app.post('/api/grupos/:id/participantes/:pid/corrigir', async (c) =>
    c.json(await servico.corrigirTelefone(c.req.param('id'), c.req.param('pid'), await corpo(c)))
  );
  app.get('/api/grupos/:id/resultado', (c) => c.json(servico.resultado(c.req.param('id'))));
  app.post('/api/grupos/:id/reenviar', async (c) => {
    const { participanteId } = await corpo(c);
    return c.json(servico.reenviar(c.req.param('id'), participanteId || null));
  });

  // ---------- Site ----------

  app.use('/*', serveStatic({ root: './public' }));
  return app;
}
