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

test('inscrição pelo link: nome único, telefone repetido e número sem WhatsApp', async () => {
  const { servico } = montar();
  const g = servico.criarGrupo({ nome: 'Família' });
  assert.throws(() => servico.infoConvite('nao-existe'), ErroUsuario);

  const { conviteToken } = servico.configurarConvite(g.id, { aberto: true });
  assert.ok(conviteToken);
  await servico.inscrever(conviteToken, { nome: 'Mãe', telefone: '(11) 91111-1111' });
  await servico.inscrever(conviteToken, { nome: 'Joãozinho', telefone: '11911111111' });
  await assert.rejects(servico.inscrever(conviteToken, { nome: 'mae', telefone: '11922222222' }), /Já existe/);
  await assert.rejects(servico.inscrever(conviteToken, { nome: 'Pai', telefone: '11 90000-0000' }), /não tem WhatsApp/);

  const info = servico.infoConvite(conviteToken);
  assert.deepEqual(info.participantes, ['Joãozinho', 'Mãe']);
  assert.ok(!JSON.stringify(info).includes('91111'), 'telefones não aparecem na página pública');

  servico.configurarConvite(g.id, { aberto: false });
  await assert.rejects(servico.inscrever(conviteToken, { nome: 'Tio', telefone: '11933333333' }), /fechadas/);

  const novo = servico.configurarConvite(g.id, { aberto: true, novoLink: true });
  assert.notEqual(novo.conviteToken, conviteToken);
  assert.throws(() => servico.infoConvite(conviteToken), ErroUsuario);
});

test('sorteio agendado acontece na hora e fecha as inscrições', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'Natal' });
  const { conviteToken } = servico.configurarConvite(g.id, { aberto: true });
  for (const [n, t] of [['A', '11911111111'], ['B', '11922222222'], ['C', '11933333333']]) {
    await servico.inscrever(conviteToken, { nome: n, telefone: t });
  }
  assert.throws(() => servico.agendar(g.id, { sortearEm: '2020-01-01T10:00' }), /futuro/);
  servico.agendar(g.id, { sortearEm: '2099-12-20T20:00' });

  servico.verificarAgendamentos('2099-12-20T19:59');
  assert.equal(servico.obterGrupo(g.id).sorteadoEm, null, 'ainda não chegou a hora');

  wa.estado = 'desconectado';
  servico.verificarAgendamentos('2099-12-20T20:00');
  assert.match(servico.obterGrupo(g.id).agendamentoErro, /Conecte o WhatsApp/);

  wa.estado = 'conectado';
  servico.verificarAgendamentos('2099-12-20T20:01');
  const depois = servico.obterGrupo(g.id);
  assert.ok(depois.sorteadoEm);
  assert.equal(depois.inscricoesAbertas, false);
  assert.equal(depois.agendamentoErro, null);
  await servico.processarFila(g.id);
  assert.equal(wa.enviadas.length, 3);
  assert.equal(servico.infoConvite(conviteToken).sorteado, true);
});

test('página pública não exige login e limita abusos', async () => {
  const { servico, wa } = montar();
  const app = criarApp({ servico, whatsapp: wa, senha: 'segredo' });
  const g = servico.criarGrupo({ nome: 'X' });
  const { conviteToken } = servico.configurarConvite(g.id, { aberto: true });
  assert.equal((await app.request(`/c/${conviteToken}`)).status, 200);
  assert.equal((await app.request(`/publico/convite/${conviteToken}`)).status, 200);
  const r = await app.request(`/publico/convite/${conviteToken}`, {
    method: 'POST',
    body: JSON.stringify({ nome: 'Ana', telefone: '11911111111' }),
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).inscrito, 'Ana');
  let ultimo;
  for (let i = 0; i < 25; i++) {
    ultimo = await app.request(`/publico/convite/${conviteToken}`, {
      method: 'POST',
      body: JSON.stringify({ nome: `P${i}`, telefone: '11922222222' }),
    });
  }
  assert.equal(ultimo.status, 429);
});

test('organizador define pares: valida conflitos e o resultado respeita', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'Natal' });
  const nomes = ['Ana', 'Beto', 'Carla', 'Duda', 'Edu'];
  nomes.forEach((n, i) => servico.adicionarParticipante(g.id, { nome: n, telefone: `1191111111${i}` }));
  const id = (n) => servico.obterGrupo(g.id).participantes.find((p) => p.nome === n).id;

  servico.definirPar(g.id, { deId: id('Ana'), paraId: id('Beto') });
  assert.throws(() => servico.definirPar(g.id, { deId: id('Carla'), paraId: id('Beto') }), /já está definido para Ana/);
  assert.throws(() => servico.definirPar(g.id, { deId: id('Carla'), paraId: id('Carla') }), /ela mesma/);
  servico.definirPar(g.id, { deId: id('Ana'), paraId: id('Duda') }); // troca o par da Ana
  servico.definirPar(g.id, { deId: id('Carla'), paraId: id('Beto') });
  assert.equal(servico.obterGrupo(g.id).paresFixos.length, 2);

  servico.sortear(g.id);
  await servico.processarFila(g.id);
  const msg = (n) => wa.enviadas.find((m) => m.texto.includes(`Olá, *${n}*`)).texto;
  assert.match(msg('Ana'), /Você tirou: \*Duda\*/);
  assert.match(msg('Carla'), /Você tirou: \*Beto\*/);
  assert.throws(() => servico.removerPar(g.id, { deId: id('Ana') }), /já foi feito/);
});

test('número errado depois do sorteio: apaga a mensagem errada e reenvia com o mesmo amigo', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'Natal' });
  for (const [n, t] of [['Ana', '11911111111'], ['Beto', '11922222222'], ['Carla', '11933333333']]) {
    servico.adicionarParticipante(g.id, { nome: n, telefone: t });
  }
  servico.sortear(g.id);
  await servico.processarFila(g.id);
  const antes = wa.enviadas.find((m) => m.texto.includes('Olá, *Beto*'));
  const amigo = /Você tirou: \*(.+?)\*/.exec(antes.texto)[1];
  const beto = servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'Beto');

  const r = await servico.corrigirTelefone(g.id, beto.id, { telefone: '11 98888-7777' });
  assert.equal(r.apagada, true);
  assert.deepEqual(wa.apagadas, [{ msgId: antes.msgId, telefone: '5511922222222' }]);
  await servico.processarFila(g.id);

  const depois = wa.enviadas.at(-1);
  assert.equal(depois.telefone, '5511988887777');
  assert.match(depois.texto, new RegExp(`Você tirou: \\*${amigo}\\*`), 'mesmo amigo de antes');
  assert.equal(wa.enviadas.length, 4);
  assert.equal(servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'Beto').status, 'enviado');
});

test('corrigir número que falhou não tenta apagar nada', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'X' });
  for (const [n, t] of [['A', '11911111111'], ['B', '11900000000'], ['C', '11933333333']]) {
    servico.adicionarParticipante(g.id, { nome: n, telefone: t });
  }
  servico.sortear(g.id);
  await servico.processarFila(g.id);
  const b = servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'B');
  assert.equal(b.status, 'falhou');
  const r = await servico.corrigirTelefone(g.id, b.id, { telefone: '11922222222' });
  assert.equal(r.apagada, null);
  assert.equal(wa.apagadas, undefined);
  await servico.processarFila(g.id);
  assert.equal(servico.obterGrupo(g.id).participantes.find((p) => p.nome === 'B').status, 'enviado');
});

test('lista de quem tirou quem só existe depois do sorteio e bate com as mensagens', async () => {
  const { servico, wa } = montar();
  const g = servico.criarGrupo({ nome: 'Natal' });
  for (const [n, t] of [['Ana', '11911111111'], ['Beto', '11922222222'], ['Carla', '11933333333']]) {
    servico.adicionarParticipante(g.id, { nome: n, telefone: t });
  }
  assert.throws(() => servico.resultado(g.id), /ainda não foi feito/);
  servico.sortear(g.id);
  await servico.processarFila(g.id);
  const lista = servico.resultado(g.id);
  assert.deepEqual(lista.map((r) => r.nome), ['Ana', 'Beto', 'Carla']);
  for (const r of lista) {
    const msg = wa.enviadas.find((m) => m.texto.includes(`Olá, *${r.nome}*`)).texto;
    assert.match(msg, new RegExp(`Você tirou: \\*${r.amigo}\\*`));
  }
});
