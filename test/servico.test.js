import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../src/db.js';
import { Servico, ErroUsuario } from '../src/servico.js';
import { WhatsAppFake } from '../src/whatsapp.js';
import { criarApp } from '../src/app.js';

function montar() {
  const db = abrirBanco(':memory:');
  const wa = new WhatsAppFake();
  console.log = () => {}; // silencia o log do fake
  const servico = new Servico({ db, whatsapp: wa, intervaloMs: [0, 0] });
  return { db, wa, servico };
}

test('nome não pode repetir, telefone pode', () => {
  const { servico } = montar();
  const g = servico.criarGrupo({ nome: 'Família' });
  servico.adicionarParticipante(g.id, { nome: 'Mãe', telefone: '11 91111-1111' });
  servico.adicionarParticipante(g.id, { nome: 'Joãozinho', telefone: '11 91111-1111' });
  assert.throws(() => servico.adicionarParticipante(g.id, { nome: '  mae ', telefone: '11 92222-2222' }), ErroUsuario);
  assert.equal(servico.obterGrupo(g.id).participantes.length, 2);
});

test('sorteia, envia uma mensagem para cada pessoa e não expõe os pares', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'Natal', dataEvento: '2026-12-24', valor: 'R$ 50' });
  const nomes = ['Ana', 'Beto', 'Carla', 'Duda'];
  // Beto e Duda dividem o celular da Ana
  const tels = ['11 91111-1111', '11 91111-1111', '11 93333-3333', '11 91111-1111'];
  nomes.forEach((nome, i) => servico.adicionarParticipante(g.id, { nome, telefone: tels[i] }));
  servico.atualizarGrupo(g.id, { evitarMesmoNumero: false });

  const depois = servico.sortear(g.id);
  assert.ok(depois.sorteadoEm);
  assert.ok(!JSON.stringify(depois).includes('sorteado_id'), 'pares não podem ir para a tela');
  await servico.processarFila(g.id);

  assert.equal(wa.enviadas.length, 4);
  for (const nome of nomes) {
    const msg = wa.enviadas.find((m) => m.texto.includes(`Olá, *${nome}*`));
    assert.ok(msg, `mensagem para ${nome}`);
    assert.match(msg.texto, /R\$ 50/);
    assert.doesNotMatch(msg.texto, new RegExp(`Você tirou: \\*${nome}\\*`));
  }
  // 3 mensagens vão para o mesmo número, cada uma com o nome de quem é
  assert.equal(wa.enviadas.filter((m) => m.telefone === '5511911111111').length, 3);
  assert.ok(servico.obterGrupo(g.id).participantes.every((p) => p.status === 'enviado'));

  await new Promise((r) => setTimeout(r, 600)); // recibo simulado
  assert.ok(servico.obterGrupo(g.id).participantes.every((p) => p.status === 'entregue'));
});

test('falha de envio é registrada e pode ser reenviada', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'X' });
  servico.adicionarParticipante(g.id, { nome: 'A', telefone: '11 91111-1111' });
  servico.adicionarParticipante(g.id, { nome: 'B', telefone: '11 90000-0000' }); // fake: sem WhatsApp
  servico.adicionarParticipante(g.id, { nome: 'C', telefone: '11 93333-3333' });
  servico.sortear(g.id);
  await servico.processarFila(g.id);

  const b = servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'B');
  assert.equal(b.status, 'falhou');
  assert.match(b.erro, /não tem WhatsApp/);

  servico.editarParticipante(g.id, b.id, { telefone: '11 92222-2222' });
  servico.reenviar(g.id);
  await servico.processarFila(g.id);
  assert.equal(servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'B').status, 'enviado');
  assert.equal(wa.enviadas.length, 3);
});

test('não sorteia sem WhatsApp conectado e bloqueia edição depois do sorteio', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'X' });
  for (const n of ['A', 'B', 'C']) servico.adicionarParticipante(g.id, { nome: n, telefone: '11 91111-1111' });
  servico.atualizarGrupo(g.id, { evitarMesmoNumero: false });
  wa.estado = 'aguardando_qr';
  assert.throws(() => servico.sortear(g.id), /Conecte o WhatsApp/);
  wa.estado = 'conectado';
  servico.sortear(g.id);
  await servico.processarFila(g.id);
  assert.throws(() => servico.adicionarParticipante(g.id, { nome: 'D', telefone: '11 94444-4444' }), /já foi feito/);
  servico.desfazerSorteio(g.id);
  servico.adicionarParticipante(g.id, { nome: 'D', telefone: '11 94444-4444' });
});

test('API exige login', async () => {
  const { servico, wa } = montar();
  const app = criarApp({ servico, whatsapp: wa, senha: 'segredo' });
  assert.equal((await app.request('/api/grupos')).status, 401);
  const errado = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ senha: 'x' }) });
  assert.equal(errado.status, 401);
  const ok = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ senha: 'segredo' }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  const r = await app.request('/api/grupos', { headers: { cookie } });
  assert.equal(r.status, 200);
});
