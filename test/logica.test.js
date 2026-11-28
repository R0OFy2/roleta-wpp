import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortear, ErroSorteio } from '../src/sorteio.js';
import { chaveNome, normalizarTelefone } from '../src/normaliza.js';
import { montarMensagem } from '../src/mensagem.js';

const pessoas = (n, tel = (i) => `55119999900${String(i).padStart(2, '0')}`) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, telefone: tel(i) }));

function validar(pares, lista) {
  assert.equal(pares.size, lista.length);
  assert.equal(new Set(pares.values()).size, lista.length, 'cada um recebe exatamente 1 presente');
  for (const [de, para] of pares) assert.notEqual(de, para, 'ninguém tira a si mesmo');
}

test('sorteio válido para vários tamanhos', () => {
  for (const n of [3, 4, 5, 10, 30]) {
    for (let k = 0; k < 50; k++) validar(sortear(pessoas(n)), pessoas(n));
  }
});

test('exige pelo menos 3 participantes', () => {
  assert.throws(() => sortear(pessoas(2)), ErroSorteio);
});

test('respeita restrições', () => {
  const lista = pessoas(6);
  const restricoes = [
    { deId: 'p0', paraId: 'p1' },
    { deId: 'p1', paraId: 'p0' },
    { deId: 'p2', paraId: 'p3' },
  ];
  for (let k = 0; k < 200; k++) {
    const pares = sortear(lista, restricoes);
    validar(pares, lista);
    assert.notEqual(pares.get('p0'), 'p1');
    assert.notEqual(pares.get('p1'), 'p0');
    assert.notEqual(pares.get('p2'), 'p3');
  }
});

test('quem divide o mesmo número não se tira (ex.: mãe e filhos)', () => {
  // p0, p1 e p2 usam o celular da mãe
  const lista = pessoas(6, (i) => (i < 3 ? '5511911111111' : `551192222222${i}`));
  for (let k = 0; k < 200; k++) {
    const pares = sortear(lista, [], { evitarMesmoNumero: true });
    validar(pares, lista);
    for (const de of ['p0', 'p1', 'p2']) assert.ok(!['p0', 'p1', 'p2'].includes(pares.get(de)));
  }
});

test('sem a opção, mesmo número pode se tirar', () => {
  const lista = pessoas(3, () => '5511911111111');
  validar(sortear(lista, [], { evitarMesmoNumero: false }), lista);
  assert.throws(() => sortear(lista, [], { evitarMesmoNumero: true }), ErroSorteio);
});

test('detecta restrições impossíveis', () => {
  const lista = pessoas(3);
  const restricoes = [{ deId: 'p0', paraId: 'p1' }, { deId: 'p0', paraId: 'p2' }];
  assert.throws(() => sortear(lista, restricoes), ErroSorteio);
});

test('usa o fallback quando um ciclo único é impossível', () => {
  // 4 pessoas; p0↔p1 só podem se tirar entre si, p2↔p3 também → só existem 2 duplas.
  const lista = pessoas(4);
  const r = [];
  for (const [a, b] of [['p0', 'p2'], ['p0', 'p3'], ['p1', 'p2'], ['p1', 'p3']]) {
    r.push({ deId: a, paraId: b }, { deId: b, paraId: a });
  }
  const pares = sortear(lista, r);
  validar(pares, lista);
  assert.equal(pares.get('p0'), 'p1');
  assert.equal(pares.get('p2'), 'p3');
});

test('chave de nome ignora acento, caixa e espaços', () => {
  assert.equal(chaveNome('  José   da Silva '), chaveNome('jose da silva'));
  assert.notEqual(chaveNome('José'), chaveNome('José Jr.'));
});

test('normaliza telefones brasileiros', () => {
  assert.equal(normalizarTelefone('(11) 99999-8888'), '5511999998888');
  assert.equal(normalizarTelefone('+55 11 99999-8888'), '5511999998888');
  assert.equal(normalizarTelefone('011 99999-8888'), '5511999998888');
  assert.equal(normalizarTelefone('31 3333-4444'), '553133334444');
  assert.equal(normalizarTelefone('+351 912 345 678'), '351912345678');
  assert.equal(normalizarTelefone('9999-8888'), null);
  assert.equal(normalizarTelefone(''), null);
});

test('mensagem troca os campos e remove linhas vazias', () => {
  const txt = montarMensagem(null, { nome: 'Ana', amigo: 'Beto', grupo: 'Família', data: '2026-12-24', valor: '' });
  assert.match(txt, /Olá, \*Ana\*/);
  assert.match(txt, /Você tirou: \*Beto\*/);
  assert.match(txt, /24\/12\/2026/);
  assert.doesNotMatch(txt, /Valor sugerido/);
});
