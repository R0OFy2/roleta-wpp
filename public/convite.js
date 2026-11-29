// Página pública: cada pessoa coloca o próprio nome e WhatsApp.
import { comemorar } from './neve.js';

const $ = (sel) => document.querySelector(sel);
const app = $('#app');
const token = location.pathname.split('/').filter(Boolean)[1] || '';
const chaveLocal = `amigo-oculto:${token}`;
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let info;
let ultimoTelefone = '';

function avisar(texto, erro = false) {
  const el = $('#aviso');
  el.textContent = texto;
  el.className = 'aviso' + (erro ? ' erro' : '');
  el.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => (el.hidden = true), erro ? 6000 : 3000);
}

function dataHora(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v || '');
  if (!m) return v || '';
  return `${m[3]}/${m[2]}/${m[1]}` + (m[4] ? ` às ${m[4]}:${m[5]}` : '');
}

function mascaraTelefone(input) {
  input.addEventListener('input', () => {
    if (input.value.trim().startsWith('+')) return;
    const d = input.value.replace(/\D/g, '').slice(0, 11);
    let v = d;
    if (d.length > 2) v = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length > 7) v = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    input.value = v;
  });
}

const inscritosAqui = () => JSON.parse(localStorage.getItem(chaveLocal) || '[]');

function htmlDetalhes() {
  return `
    <div class="detalhes">
      ${info.sortearEm ? `<div>🎲 <b>Sorteio:</b> ${esc(dataHora(info.sortearEm))}</div>` : ''}
      ${info.dataEvento ? `<div>📅 <b>Troca de presentes:</b> ${esc(dataHora(info.dataEvento))}</div>` : ''}
      ${info.valor ? `<div>💰 <b>Valor sugerido:</b> ${esc(info.valor)}</div>` : ''}
    </div>`;
}

function htmlConfirmados() {
  if (!info.participantes.length) return '';
  return `
    <section class="cartao">
      <h2>Já confirmados (${info.participantes.length})</h2>
      <div class="chips">${info.participantes.map((n) => `<span class="chip">${esc(n)}</span>`).join('')}</div>
    </section>`;
}

function telaFormulario() {
  const meus = inscritosAqui();
  app.innerHTML = `
    <h1>${esc(info.nome)}</h1>
    <section class="cartao">
      <h2>🎁 Você foi convidado para o amigo oculto!</h2>
      ${htmlDetalhes()}
      <p class="dica">Coloque seu nome e WhatsApp. ${info.sortearEm ? 'No dia do sorteio' : 'Quando o sorteio for feito'}, você recebe no WhatsApp quem tirou. 🤫</p>
      ${meus.length ? `<p class="dica">✅ Deste celular você já inscreveu: <b>${meus.map(esc).join(', ')}</b></p>` : ''}
      <form id="form">
        <div class="campo"><label for="nome">Seu nome</label>
          <input id="nome" name="nome" placeholder="Como a família te chama" required autocomplete="name" maxlength="60" /></div>
        <div class="campo"><label for="telefone">Seu WhatsApp</label>
          <input id="telefone" name="telefone" placeholder="(11) 99999-9999" required inputmode="tel" autocomplete="tel" value="${esc(ultimoTelefone)}" /></div>
        <p class="dica">👶 Criança sem celular? Coloque o WhatsApp do pai ou da mãe. A mensagem chega com o nome dela.</p>
        <button type="submit" class="grande">Quero participar 🎁</button>
      </form>
    </section>
    ${htmlConfirmados()}`;

  const form = $('#form');
  mascaraTelefone(form.telefone);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const botao = form.querySelector('button');
    botao.disabled = true;
    botao.textContent = 'Enviando… 🎅';
    try {
      const r = await fetch(`/publico/convite/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome: form.nome.value, telefone: form.telefone.value }),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json.erro || 'Não foi possível se inscrever. Tente de novo.');
      ultimoTelefone = form.telefone.value;
      localStorage.setItem(chaveLocal, JSON.stringify([...inscritosAqui(), json.inscrito]));
      info = json;
      telaSucesso(json.inscrito);
    } catch (err) {
      avisar(err.message, true);
      botao.disabled = false;
      botao.textContent = 'Quero participar 🎁';
    }
  };
}

function telaSucesso(nome) {
  app.innerHTML = `
    <h1>${esc(info.nome)}</h1>
    <section class="cartao" style="text-align:center">
      <div class="festa">🎉🎁</div>
      <h2>Você está dentro, ${esc(nome)}!</h2>
      <p class="dica">${
        info.sortearEm
          ? `No dia <b>${esc(dataHora(info.sortearEm))}</b> o sorteio é feito e você recebe no WhatsApp quem tirou.`
          : 'Quando o sorteio for feito, você recebe no WhatsApp quem tirou.'
      } Não conte pra ninguém! 🤫</p>
      ${htmlDetalhes()}
      <button class="secundario" id="outra" style="width:100%;margin-top:8px">Inscrever outra pessoa (ex.: um filho)</button>
    </section>
    ${htmlConfirmados()}`;
  $('#outra').onclick = telaFormulario;
  comemorar();
}

function telaFechada() {
  app.innerHTML = `
    <h1>${esc(info.nome)}</h1>
    <section class="cartao" style="text-align:center">
      <div class="festa">${info.sorteado ? '🎁' : '🔒'}</div>
      <h2>${info.sorteado ? 'O sorteio já foi feito!' : 'As inscrições estão fechadas'}</h2>
      <p class="dica">${
        info.sorteado
          ? 'Quem se inscreveu já recebeu no WhatsApp quem tirou.'
          : 'Fale com quem está organizando o amigo oculto.'
      }</p>
      ${htmlDetalhes()}
    </section>
    ${htmlConfirmados()}`;
}

async function iniciar() {
  try {
    const r = await fetch(`/publico/convite/${token}`);
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(json.erro || 'Link inválido.');
    info = json;
    document.title = `${info.nome} 🎁 Amigo Oculto`;
    info.aberto ? telaFormulario() : telaFechada();
  } catch (e) {
    app.innerHTML = `<section class="cartao vazio">😕 ${esc(e.message)}</section>`;
  }
}

iniciar();
