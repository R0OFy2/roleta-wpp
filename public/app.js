// ---------- Utilitários ----------

import { comemorar } from './neve.js';

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const app = $('#app');
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let timerAviso;
function avisar(texto, erro = false) {
  const el = $('#aviso');
  el.textContent = texto;
  el.className = 'aviso' + (erro ? ' erro' : '');
  el.hidden = false;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => (el.hidden = true), erro ? 6000 : 3000);
}

async function api(caminho, { metodo = 'GET', dados } = {}) {
  const r = await fetch('/api' + caminho, {
    method: metodo,
    headers: dados ? { 'Content-Type': 'application/json' } : {},
    body: dados ? JSON.stringify(dados) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (r.status === 401 && caminho !== '/login') {
    location.hash = '#/login';
    throw new Error(json.erro || 'Faça login.');
  }
  if (!r.ok) throw new Error(json.erro || 'Erro inesperado.');
  return json;
}

/** Executa uma ação mostrando o erro para o usuário, se houver. */
async function acao(fn, sucesso) {
  try {
    const r = await fn();
    if (sucesso) avisar(sucesso);
    return r;
  } catch (e) {
    avisar(e.message, true);
  }
}

function formatarTelefone(t) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(t);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${t}`;
}

/** Máscara (11) 99999-9999 enquanto digita (só para números brasileiros). */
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

const ehCelular = matchMedia('(pointer: coarse)').matches;
const AVATARES = ['🎅', '🤶', '🧝', '⛄', '🦌', '🎄', '🌟', '🍪', '🔔', '🎁', '🧦', '🕯️'];
const avatar = (nome) => AVATARES[[...nome].reduce((a, c) => a + c.codePointAt(0), 0) % AVATARES.length];

/**
 * Janela para editar campos (substitui o prompt(), que fica feio no celular).
 * campos: [{ nome, rotulo, valor, tel? }]. Retorna os valores ou null se cancelar.
 */
function perguntar(titulo, campos) {
  const d = $('#dialogo');
  d.innerHTML = `
    <form method="dialog">
      <h2>${esc(titulo)}</h2>
      ${campos
        .map(
          (c) => `<div class="campo"><label>${esc(c.rotulo)}</label>
            <input name="${c.nome}" value="${esc(c.valor)}" ${c.tel ? 'inputmode="tel"' : ''} required /></div>`
        )
        .join('')}
      <div class="linha">
        <button type="button" class="secundario fixo" value="cancelar">Cancelar</button>
        <button type="submit" class="fixo" value="ok">Salvar</button>
      </div>
    </form>`;
  const form = d.querySelector('form');
  campos.filter((c) => c.tel).forEach((c) => mascaraTelefone(form[c.nome]));
  return new Promise((resolve) => {
    form.querySelector('[value=cancelar]').onclick = () => d.close();
    form.onsubmit = (e) => {
      e.preventDefault();
      resolve(Object.fromEntries(campos.map((c) => [c.nome, form[c.nome].value])));
      d.close();
    };
    d.onclose = () => resolve(null);
    d.showModal();
  });
}

function dataHora(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v || '');
  if (!m) return v || '';
  return `${m[3]}/${m[2]}/${m[1]}` + (m[4] ? ` às ${m[4]}:${m[5]}` : '');
}

/** "Faltam 3 dias e 4 h" até a data/hora local "AAAA-MM-DDTHH:MM". */
function faltam(v) {
  const ms = new Date(v) - Date.now();
  if (!(ms > 0)) return 'É agora! O sorteio acontece em instantes…';
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return `Faltam ${d} dia${d > 1 ? 's' : ''} e ${h} h`;
  if (h) return `Faltam ${h} h e ${m} min`;
  return `Faltam ${m || 1} min`;
}

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    avisar('Copiado! 📋');
  } catch {
    prompt('Copie o link:', texto); // sem HTTPS o navegador bloqueia a cópia automática
  }
}

let config = { urlPublica: null };

const NOMES_STATUS = {
  pendente: 'Na fila',
  enviando: 'Enviando…',
  enviado: 'Enviado ✓',
  entregue: 'Entregue ✓✓',
  lido: 'Lido ✓✓',
  falhou: 'Falhou',
};

// ---------- Rotas ----------

let timerAtualizar;
let rotaAtual = 0; // muda a cada navegação; telas antigas param de atualizar
function rotear() {
  clearInterval(timerAtualizar);
  rotaAtual++;
  const h = location.hash || '#/';
  $('#sair').hidden = h === '#/login';
  if (h === '#/login') return telaLogin();
  const m = /^#\/grupo\/([\w-]+)$/.exec(h);
  if (m) return telaGrupo(m[1]);
  return telaInicio();
}
window.addEventListener('hashchange', rotear);
$('#sair').onclick = async () => {
  await api('/logout', { metodo: 'POST' });
  location.hash = '#/login';
};

// ---------- Login ----------

function telaLogin() {
  app.innerHTML = `
    <form class="cartao login" id="form-login">
      <div class="gorro">🎅</div>
      <h1>Ho ho ho!</h1>
      <p class="dica">Painel do organizador do amigo oculto</p>
      <div class="campo"><input type="password" name="senha" placeholder="Senha do organizador" autofocus required /></div>
      <button type="submit" style="width:100%">Entrar</button>
    </form>`;
  $('#form-login').onsubmit = async (e) => {
    e.preventDefault();
    const ok = await acao(() => api('/login', { metodo: 'POST', dados: { senha: e.target.senha.value } }));
    if (ok) location.hash = '#/';
  };
}

// ---------- WhatsApp ----------

function htmlWhatsApp(w) {
  if (w.estado === 'conectado') {
    return `
      <div class="whats">
        <div style="flex:1">
          <h2><span class="ponto on"></span>WhatsApp conectado</h2>
          <div class="dica">As mensagens serão enviadas pelo número <b>${esc(formatarTelefone(w.numero || ''))}</b>${w.fake ? ' (modo de teste: nada é enviado de verdade)' : ''}.</div>
        </div>
        <button class="perigo fixo" id="wa-sair">Desconectar</button>
      </div>`;
  }
  if (w.estado === 'aguardando_qr' && w.qr) {
    return `
      <div class="whats">
        <img src="${w.qr}" alt="QR Code do WhatsApp" />
        <div style="flex:1;min-width:200px">
          <h2><span class="ponto off"></span>Conecte o WhatsApp</h2>
          <ol class="dica" style="padding-left:18px">
            <li>Abra o WhatsApp no celular</li>
            <li>Toque em <b>⋮ Mais opções</b> (ou <b>Configurações</b> no iPhone) → <b>Dispositivos conectados</b></li>
            <li>Toque em <b>Conectar um dispositivo</b> e aponte para este código</li>
          </ol>
          ${ehCelular ? '<div class="alerta-qr">📱 Está no celular? Abra este painel no computador para ler o QR Code com o celular. Depois de conectado, pode usar tudo por aqui.</div>' : ''}
        </div>
      </div>`;
  }
  return `<h2><span class="ponto off"></span>Conectando ao WhatsApp…</h2><div class="dica">Aguarde alguns segundos.</div>`;
}

function ligarWhatsApp(raiz) {
  const btn = $('#wa-sair', raiz);
  if (btn) {
    btn.onclick = () => {
      if (confirm('Desconectar este WhatsApp do sistema? Depois será preciso ler o QR Code de novo.')) {
        acao(() => api('/whatsapp/sair', { metodo: 'POST' }), 'WhatsApp desconectado.');
      }
    };
  }
}

// ---------- Início ----------

async function telaInicio() {
  const rota = rotaAtual;
  app.innerHTML = `
    <section class="cartao" id="wa"></section>
    <section class="cartao">
      <h2>Novo amigo oculto</h2>
      <form id="form-grupo" class="linha">
        <input name="nome" placeholder="Ex.: Natal da Família 2026" required autocomplete="off" />
        <button class="fixo" type="submit">Criar</button>
      </form>
    </section>
    <section class="cartao">
      <h2>Seus sorteios</h2>
      <ul class="lista" id="grupos"><li class="vazio">Carregando…</li></ul>
    </section>`;

  $('#form-grupo').onsubmit = async (e) => {
    e.preventDefault();
    const g = await acao(() => api('/grupos', { metodo: 'POST', dados: { nome: e.target.nome.value } }));
    if (g) location.hash = `#/grupo/${g.id}`;
  };

  let ultimoWa = '';
  const atualizarWa = async () => {
    const w = await api('/whatsapp').catch(() => null);
    if (!w || rota !== rotaAtual) return;
    const chave = JSON.stringify(w);
    if (chave === ultimoWa) return;
    ultimoWa = chave;
    $('#wa').innerHTML = htmlWhatsApp(w);
    ligarWhatsApp($('#wa'));
  };
  timerAtualizar = setInterval(atualizarWa, 2500);
  atualizarWa();

  const grupos = await api('/grupos').catch(() => []);
  if (rota !== rotaAtual) return;
  $('#grupos').innerHTML = grupos.length
    ? grupos
        .map(
          (g) => `
        <li><span class="avatar">🎄</span><a class="nome" href="#/grupo/${g.id}">${esc(g.nome)}
          <span class="sub">${g.participantes} participante(s)${g.sorteado_em ? ` · ${g.enviados}/${g.participantes} mensagens enviadas` : g.sortear_em ? ` · ⏰ sorteio ${esc(dataHora(g.sortear_em))}` : ' · ainda não sorteado'}${!g.sorteado_em && g.inscricoes_abertas ? ' · 📨 inscrições abertas' : ''}</span></a>
          <span class="selo ${g.sorteado_em ? 'entregue' : 'pendente'}">${g.sorteado_em ? 'Sorteado' : 'Montando'}</span>
        </li>`
        )
        .join('')
    : '<li class="vazio">Nenhum sorteio ainda. Crie o primeiro acima. 🎄</li>';
}

// ---------- Grupo ----------

async function telaGrupo(id) {
  const rota = rotaAtual;
  let g;
  let wa;
  try {
    [g, wa, config] = await Promise.all([api(`/grupos/${id}`), api('/whatsapp'), api('/config')]);
  } catch (e) {
    if (rota === rotaAtual) app.innerHTML = `<div class="cartao vazio">${esc(e.message)} <a href="#/">Voltar</a></div>`;
    return;
  }
  if (rota !== rotaAtual) return;

  const executar = async (fn, sucesso) => {
    const novo = await acao(fn, sucesso);
    if (novo && novo.id) {
      g = novo;
      desenhar();
    }
    return novo;
  };

  function contagemTelefones() {
    const c = {};
    for (const p of g.participantes) c[p.telefone] = (c[p.telefone] || 0) + 1;
    return c;
  }
  const nomePorId = (pid) => g.participantes.find((p) => p.id === pid)?.nome ?? '?';

  function desenhar() {
    const sorteado = !!g.sorteadoEm;
    app.innerHTML = `
      <a href="#/" class="voltar">← Voltar</a>
      <h1>${esc(g.nome)}</h1>
      ${wa.estado === 'conectado' ? '' : `<section class="cartao" id="wa"></section>`}
      ${sorteado ? htmlEnvio() + htmlResultado() : htmlMontagem()}
      ${htmlConfig()}
      <section class="cartao">
        <h2>Zona de perigo</h2>
        <div class="linha">
          ${sorteado ? '<button class="perigo" id="desfazer">Desfazer sorteio</button>' : ''}
          <button class="perigo" id="excluir">Excluir este amigo oculto</button>
        </div>
        <div class="dica">Depois do evento, exclua o grupo para apagar os nomes e telefones.</div>
      </section>`;
    if ($('#wa')) {
      $('#wa').innerHTML = htmlWhatsApp(wa);
      ligarWhatsApp($('#wa'));
    }
    sorteado ? (ligarEnvio(), ligarResultado()) : ligarMontagem();
    ligarConfig();

    $('#excluir').onclick = async () => {
      if (!confirm(`Excluir "${g.nome}" e todos os participantes? Não dá para desfazer.`)) return;
      if (await acao(() => api(`/grupos/${id}`, { metodo: 'DELETE' }), 'Excluído.')) location.hash = '#/';
    };
    const desfazer = $('#desfazer');
    if (desfazer) {
      desfazer.onclick = () => {
        if (
          confirm(
            'Desfazer o sorteio? As mensagens que já foram enviadas NÃO são apagadas do WhatsApp das pessoas. Use só se precisar refazer tudo (ex.: entrou alguém novo).'
          )
        ) {
          executar(() => api(`/grupos/${id}/desfazer`, { metodo: 'POST' }), 'Sorteio desfeito. Agora você pode editar e sortear de novo.');
        }
      };
    }
  }

  // ----- Antes do sorteio -----

  function htmlMontagem() {
    return htmlConvite() + htmlAgendamento() + htmlParticipantesCartao() + htmlMontagemResto();
  }

  function linkConvite() {
    const base = config.urlPublica || location.origin;
    return `${base}/c/${g.conviteToken}`;
  }

  function htmlConvite() {
    if (!g.inscricoesAbertas) {
      return `
      <section class="cartao">
        <h2>📨 Link de inscrição</h2>
        <div class="dica">Mande um link no grupo da família: cada pessoa coloca o próprio nome e WhatsApp, e aparece aqui na lista automaticamente.</div>
        <button id="abrir-convite" style="width:100%">Criar link de inscrição</button>
      </section>`;
    }
    const link = linkConvite();
    const local = !config.urlPublica && /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
    return `
      <section class="cartao">
        <h2>📨 Inscrições abertas</h2>
        <div class="dica">Mande este link para a família. Quem se inscrever aparece na lista abaixo.</div>
        <div class="link-convite">🔗 <span>${esc(link)}</span></div>
        ${local ? '<div class="alerta-box">⚠️ Você abriu o painel por um endereço local, então este link só funciona na sua rede. Abra o painel pelo endereço público (o do Tailscale) para gerar o link certo, ou coloque <code>URL_PUBLICA=</code> no arquivo <code>.env</code>.</div>' : ''}
        <div class="linha">
          <button id="compartilhar" class="botao-whats">Mandar no WhatsApp</button>
          <button id="copiar" class="secundario">Copiar link</button>
        </div>
        <div class="linha" style="margin-top:6px">
          <button id="fechar-convite" class="link fixo">Fechar inscrições</button>
          <button id="novo-link" class="link fixo">Gerar link novo</button>
        </div>
      </section>`;
  }

  function htmlAgendamento() {
    if (g.sortearEm) {
      return `
      <section class="cartao">
        <h2>⏰ Sorteio automático</h2>
        <div class="detalhes"><div>🎲 <b>${esc(dataHora(g.sortearEm))}</b></div></div>
        <div class="contagem" id="contagem">${faltam(g.sortearEm)}</div>
        ${g.agendamentoErro ? `<div class="erro-box">⚠️ Não foi possível sortear: ${esc(g.agendamentoErro)} O sistema tenta de novo a cada 30 segundos.</div>` : ''}
        <div class="dica">Na hora marcada, as inscrições fecham, o sorteio é feito e cada pessoa recebe no WhatsApp quem tirou. <b>Deixe o computador ligado e o WhatsApp conectado até lá.</b></div>
        <button id="cancelar-agenda" class="perigo" style="width:100%">Cancelar agendamento</button>
      </section>`;
    }
    return `
      <section class="cartao">
        <h2>⏰ Agendar o sorteio</h2>
        <div class="dica">Escolha o dia e a hora. O sistema sorteia e manda as mensagens sozinho.</div>
        <form id="form-agenda" class="linha">
          <input type="datetime-local" name="sortearEm" required />
          <button class="fixo" type="submit">Agendar</button>
        </form>
      </section>`;
  }

  function ligarConviteAgendamento() {
    const conv = (dados, msg) => executar(() => api(`/grupos/${id}/convite`, { metodo: 'PUT', dados }), msg);
    const on = (sel, fn) => {
      const el = $(sel);
      if (el) el.onclick = fn;
    };
    on('#abrir-convite', () => conv({ aberto: true }, 'Link criado! Agora é só mandar para a família.'));
    on('#fechar-convite', () => {
      if (confirm('Fechar as inscrições? Quem abrir o link verá que estão encerradas.')) conv({ aberto: false }, 'Inscrições fechadas.');
    });
    on('#novo-link', () => {
      if (confirm('Gerar um link novo? O link antigo para de funcionar.')) conv({ aberto: true, novoLink: true }, 'Link novo criado.');
    });
    on('#copiar', () => copiar(linkConvite()));
    on('#compartilhar', () => {
      const texto =
        `🎁 *Amigo Oculto ${g.nome}*\n\nEntre no link e coloque seu nome e WhatsApp para participar:\n${linkConvite()}` +
        (g.sortearEm ? `\n\n🎲 O sorteio será em ${dataHora(g.sortearEm)} e cada um recebe no WhatsApp quem tirou!` : '');
      window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
    });
    on('#cancelar-agenda', () => {
      if (confirm('Cancelar o sorteio automático?'))
        executar(() => api(`/grupos/${id}/agendamento`, { metodo: 'PUT', dados: { sortearEm: null } }), 'Agendamento cancelado.');
    });
    const fa = $('#form-agenda');
    if (fa) {
      fa.onsubmit = (e) => {
        e.preventDefault();
        executar(
          () => api(`/grupos/${id}/agendamento`, { metodo: 'PUT', dados: { sortearEm: fa.sortearEm.value } }),
          '⏰ Sorteio agendado!'
        );
      };
    }
  }

  /** Botões de editar/remover da lista de participantes (religados quando a lista muda). */
  function ligarLista() {
    app.querySelectorAll('[data-remover]').forEach((b) => {
      b.onclick = () => executar(() => api(`/grupos/${id}/participantes/${b.dataset.remover}`, { metodo: 'DELETE' }));
    });
    app.querySelectorAll('[data-editar]').forEach((b) => {
      b.onclick = async () => {
        const p = g.participantes.find((x) => x.id === b.dataset.editar);
        const r = await perguntar(`Editar ${p.nome}`, [
          { nome: 'nome', rotulo: 'Nome', valor: p.nome },
          { nome: 'telefone', rotulo: 'WhatsApp (DDD + número)', valor: formatarTelefone(p.telefone), tel: true },
        ]);
        if (r) executar(() => api(`/grupos/${id}/participantes/${p.id}`, { metodo: 'PUT', dados: r }), 'Salvo.');
      };
    });
  }

  function htmlParticipantesCartao() {
    const n = g.participantes.length;
    return `
      <section class="cartao">
        <h2>Participantes (<span id="n-part">${n}</span>)</h2>
        <div class="dica">O nome não pode repetir. O telefone pode: crianças podem usar o WhatsApp dos pais, e cada pessoa recebe a própria mensagem com o nome dela.</div>
        <form id="form-part" class="linha" style="margin-bottom:8px">
          <input name="nome" placeholder="Nome" required autocomplete="off" />
          <input name="telefone" placeholder="WhatsApp: (11) 99999-9999" required inputmode="tel" autocomplete="off" />
          <button class="fixo" type="submit">Adicionar</button>
        </form>
        <ul class="lista" id="lista-part">
          ${htmlListaParticipantes()}
        </ul>
      </section>`;
  }

  function htmlListaParticipantes() {
    const tels = contagemTelefones();
    return (
            g.participantes
              .map(
                (p) => `
            <li>
              <span class="avatar">${avatar(p.nome)}</span>
              <span class="nome">${esc(p.nome)}<span class="sub">${esc(formatarTelefone(p.telefone))}</span></span>
              <span class="acoes">
                ${tels[p.telefone] > 1 ? `<span class="selo compartilhado" title="Mais de uma pessoa usa este número">📱 mesmo nº</span>` : ''}
                <button class="link" data-editar="${p.id}">Editar</button>
                <button class="link" data-remover="${p.id}" aria-label="Remover ${esc(p.nome)}">✕</button>
              </span>
            </li>`
              )
              .join('') || '<li class="vazio">Adicione as pessoas aqui ou mande o link de inscrição.</li>'
    );
  }

  function htmlMontagemResto() {
    const n = g.participantes.length;
    return `

      <section class="cartao">
        <h2>Restrições <span class="dica">(opcional)</span></h2>
        <div class="dica">Ex.: casais não se tiram.</div>
        ${
          n >= 2
            ? `<form id="form-rest" class="linha">
                <select name="deId">${g.participantes.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select>
                <span class="fixo" style="align-self:center">não tira</span>
                <select name="paraId">${g.participantes.map((p, i) => `<option value="${p.id}" ${i === 1 ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
                <button class="fixo secundario" type="submit">Adicionar</button>
              </form>
              <label class="check" style="margin-top:8px"><input type="checkbox" id="mutua" checked /> Vale para os dois lados</label>`
            : ''
        }
        <ul class="lista">
          ${g.restricoes
            .map(
              (r) => `
            <li><span class="nome">${esc(nomePorId(r.deId))} <span style="font-weight:400">não tira</span> ${esc(nomePorId(r.paraId))}</span>
            <button class="link" data-rest="${r.deId}|${r.paraId}">Remover</button></li>`
            )
            .join('')}
        </ul>
      </section>

      <details class="cartao" id="pares" ${paresAberto ? 'open' : ''}>
        <summary style="cursor:pointer;font-weight:800">🎯 Escolher quem tira quem <span class="dica">(${g.paresFixos.length ? `${g.paresFixos.length} definido${g.paresFixos.length > 1 ? 's' : ''}` : 'opcional'})</span></summary>
        <div class="dica" style="margin-top:10px">Esses pares saem com certeza; o resto continua sorteado. Ninguém fica sabendo: a mensagem é igual à das outras pessoas. Um par escolhido vale mais que as restrições.</div>
        ${
          n >= 2
            ? `<form id="form-par" class="linha">
                <select name="deId">${g.participantes.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select>
                <span class="fixo" style="align-self:center">tira</span>
                <select name="paraId">${g.participantes.map((p, i) => `<option value="${p.id}" ${i === 1 ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
                <button class="fixo secundario" type="submit">Definir</button>
              </form>`
            : '<div class="dica">Adicione participantes primeiro.</div>'
        }
        <ul class="lista">
          ${g.paresFixos
            .map(
              (r) => `
            <li><span class="nome">🎯 ${esc(nomePorId(r.deId))} <span style="font-weight:400">tira</span> ${esc(nomePorId(r.paraId))}</span>
            <button class="link" data-par="${r.deId}">Remover</button></li>`
            )
            .join('')}
        </ul>
      </details>

      <section class="cartao">
        <button class="grande" id="sortear" ${n < 3 || wa.estado !== 'conectado' ? 'disabled' : ''}>${g.sortearEm ? '🎲 Sortear agora (sem esperar)' : '🎲 Sortear e enviar no WhatsApp'}</button>
        <div class="dica" style="text-align:center">
          ${
            wa.estado !== 'conectado'
              ? 'Conecte o WhatsApp primeiro (QR Code acima).'
              : n < 3
                ? 'Adicione pelo menos 3 participantes.'
                : 'Cada pessoa recebe automaticamente quem tirou. Você não verá o resultado.'
          }
        </div>
      </section>`;
  }

  function ligarMontagem() {
    const form = $('#form-part');
    mascaraTelefone(form.telefone);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const novo = await executar(() =>
        api(`/grupos/${id}/participantes`, { metodo: 'POST', dados: { nome: form.nome.value, telefone: form.telefone.value } })
      );
      if (novo) $('#form-part').nome.focus();
    };
    ligarConviteAgendamento();
    ligarLista();
    const fr = $('#form-rest');
    if (fr) {
      fr.onsubmit = (e) => {
        e.preventDefault();
        executar(() =>
          api(`/grupos/${id}/restricoes`, {
            metodo: 'POST',
            dados: { deId: fr.deId.value, paraId: fr.paraId.value, mutua: $('#mutua').checked },
          })
        );
      };
    }
    app.querySelectorAll('[data-rest]').forEach((b) => {
      const [deId, paraId] = b.dataset.rest.split('|');
      b.onclick = () => executar(() => api(`/grupos/${id}/restricoes`, { metodo: 'DELETE', dados: { deId, paraId } }));
    });
    const fp = $('#form-par');
    if (fp) {
      fp.onsubmit = (e) => {
        e.preventDefault();
        executar(() => api(`/grupos/${id}/pares`, { metodo: 'POST', dados: { deId: fp.deId.value, paraId: fp.paraId.value } }), '🎯 Par definido.');
      };
    }
    app.querySelectorAll('[data-par]').forEach((b) => {
      b.onclick = () => executar(() => api(`/grupos/${id}/pares`, { metodo: 'DELETE', dados: { deId: b.dataset.par } }));
    });
    $('#pares').ontoggle = () => (paresAberto = $('#pares').open);
    $('#sortear').onclick = async () => {
      if (!confirm(`Sortear agora e enviar ${g.participantes.length} mensagens no WhatsApp?`)) return;
      app.querySelector('#sortear').disabled = true;
      const r = await executar(() => api(`/grupos/${id}/sortear`, { metodo: 'POST' }), '🎉 Sorteio feito! Enviando as mensagens…');
      if (r) comemorar();
    };
  }

  // ----- Depois do sorteio -----

  function htmlEnvio() {
    const ps = g.participantes;
    const ok = ps.filter((p) => ['enviado', 'entregue', 'lido'].includes(p.status)).length;
    const falhas = ps.filter((p) => p.status === 'falhou').length;
    const pendentes = ps.filter((p) => p.status === 'pendente').length;
    const tels = contagemTelefones();
    return `
      <section class="cartao" id="envio">
        ${g.enviando ? '<div class="presente-girando">🎁</div>' : ok === ps.length ? '<div class="festa">🎄🎉</div>' : ''}
        <h2>${g.enviando ? 'Enviando mensagens…' : ok === ps.length ? '🎉 Todas as mensagens foram enviadas!' : 'Envio das mensagens'}</h2>
        <div class="barra"><div style="width:${(ok / ps.length) * 100}%"></div></div>
        <div class="dica">${ok} de ${ps.length} enviadas${falhas ? ` · <b style="color:var(--vermelho)">${falhas} com falha</b>` : ''}. Os pares ficam em segredo: só cada pessoa sabe quem tirou.</div>
        ${
          !g.enviando && (falhas || pendentes)
            ? `<button id="reenviar-falhas" style="margin-bottom:10px">Reenviar / retomar envio (${falhas + pendentes})</button>`
            : ''
        }
        <ul class="lista">
          ${ps
            .map(
              (p) => `
            <li>
              <span class="avatar">${avatar(p.nome)}</span>
              <span class="nome">${esc(p.nome)}
                <span class="sub">${esc(formatarTelefone(p.telefone))}${tels[p.telefone] > 1 ? ' · 📱 compartilhado' : ''}${p.erro ? ` · <b style="color:var(--vermelho)">${esc(p.erro)}</b>` : ''}</span>
              </span>
              <span class="acoes">
                <span class="selo ${p.status}">${NOMES_STATUS[p.status] ?? p.status}</span>
                ${
                  g.enviando
                    ? ''
                    : `<button class="link" data-tel="${p.id}" title="Corrigir número e reenviar">Corrigir nº</button>
                       <button class="link" data-reenviar="${p.id}">Reenviar</button>`
                }
              </span>
            </li>`
            )
            .join('')}
        </ul>
      </section>`;
  }

  function ligarEnvio() {
    const rf = $('#reenviar-falhas');
    if (rf) rf.onclick = () => executar(() => api(`/grupos/${id}/reenviar`, { metodo: 'POST', dados: {} }), 'Reenviando…');
    app.querySelectorAll('[data-reenviar]').forEach((b) => {
      b.onclick = () => {
        const p = g.participantes.find((x) => x.id === b.dataset.reenviar);
        if (confirm(`Reenviar a mensagem para ${p.nome}?`)) {
          executar(() => api(`/grupos/${id}/reenviar`, { metodo: 'POST', dados: { participanteId: p.id } }), 'Reenviando…');
        }
      };
    });
    app.querySelectorAll('[data-tel]').forEach((b) => {
      b.onclick = async () => {
        const p = g.participantes.find((x) => x.id === b.dataset.tel);
        const jaFoi = ['enviado', 'entregue', 'lido'].includes(p.status);
        const r = await perguntar(`WhatsApp de ${p.nome}`, [
          { nome: 'telefone', rotulo: 'Número correto (DDD + número)', valor: formatarTelefone(p.telefone), tel: true },
        ]);
        if (!r) return;
        if (
          jaFoi &&
          !confirm(
            `A mensagem que foi para ${formatarTelefone(p.telefone)} será APAGADA PARA TODOS e ${p.nome} recebe de novo no número novo, com o mesmo amigo. Continuar?`
          )
        )
          return;
        avisar(jaFoi ? 'Apagando a mensagem errada…' : 'Corrigindo…');
        const novo = await acao(() => api(`/grupos/${id}/participantes/${p.id}/corrigir`, { metodo: 'POST', dados: r }));
        if (!novo) return;
        g = novo;
        desenhar();
        if (novo.apagada === true) avisar('🗑️ Mensagem errada apagada para todos. Reenviando para o número certo…');
        else if (novo.apagada === false)
          avisar(`Não consegui apagar a mensagem antiga (${novo.erroApagar}). Reenviando para o número certo mesmo assim.`, true);
        else avisar('Número corrigido. Enviando…');
      };
    });
  }

  // ----- Resultado (quem tirou quem) -----

  function textoResultado() {
    return [`🎁 Amigo Oculto ${g.nome}`, '', ...resultado.map((r) => `${r.nome} → ${r.amigo ?? '?'}`)].join('\n');
  }

  function htmlResultado() {
    if (!resultado) {
      return `
      <section class="cartao" id="resultado">
        <h2>👀 Quem tirou quem</h2>
        <div class="dica">A lista fica escondida para ninguém ver por cima do seu ombro.</div>
        <button id="ver-resultado" class="secundario" style="width:100%">Mostrar a lista</button>
      </section>`;
    }
    return `
      <section class="cartao" id="resultado">
        <h2>👀 Quem tirou quem</h2>
        <ul class="lista">
          ${resultado
            .map(
              (r) => `<li><span class="avatar">${avatar(r.nome)}</span>
                <span class="nome">${esc(r.nome)} <span style="font-weight:400">tirou</span> ${esc(r.amigo ?? '?')}</span></li>`
            )
            .join('')}
        </ul>
        <div class="linha" style="margin-top:10px">
          <button id="copiar-resultado" class="secundario">Copiar lista</button>
          <button id="esconder-resultado" class="secundario">Esconder</button>
        </div>
      </section>`;
  }

  function ligarResultado() {
    const ver = $('#ver-resultado');
    if (ver) {
      ver.onclick = async () => {
        if (!confirm('Mostrar a lista de quem tirou quem nesta tela?')) return;
        const r = await acao(() => api(`/grupos/${id}/resultado`));
        if (!r) return;
        resultado = r;
        desenhar();
        $('#resultado').scrollIntoView({ behavior: 'smooth' });
      };
    }
    const copiarBtn = $('#copiar-resultado');
    if (copiarBtn) copiarBtn.onclick = () => copiar(textoResultado());
    const esconder = $('#esconder-resultado');
    if (esconder) {
      esconder.onclick = () => {
        resultado = null;
        desenhar();
      };
    }
  }

  // ----- Configurações -----

  function htmlConfig() {
    return `
      <details class="cartao" id="config">
        <summary style="cursor:pointer;font-weight:700">⚙️ Configurações e texto da mensagem</summary>
        <form id="form-config" style="margin-top:14px">
          <div class="campo"><label>Nome do amigo oculto</label><input name="nome" value="${esc(g.nome)}" required /></div>
          <div class="linha campo">
            <div><label>Data da troca</label><input type="date" name="dataEvento" value="${esc(g.dataEvento || '')}" /></div>
            <div><label>Valor sugerido</label><input name="valor" placeholder="Ex.: R$ 50" value="${esc(g.valor || '')}" /></div>
          </div>
          <div class="campo">
            <label class="check"><input type="checkbox" name="evitarMesmoNumero" ${g.evitarMesmoNumero ? 'checked' : ''} ${g.sorteadoEm ? 'disabled' : ''} />
              <span>Quem divide o mesmo número não se tira<br /><span class="dica">Ex.: se a mãe e o filho usam o mesmo celular, ela veria quem o filho tirou e acabaria a surpresa.</span></span>
            </label>
          </div>
          <div class="campo">
            <label>Mensagem</label>
            <div class="dica">Campos: <code>{nome}</code> quem recebe, <code>{amigo}</code> quem a pessoa tirou, <code>{grupo}</code>, <code>{data}</code>, <code>{valor}</code>. Linhas com campos vazios somem. Use *texto* para negrito.</div>
            <textarea name="mensagem"></textarea>
          </div>
          <div class="campo"><label>Prévia</label><div class="previa" id="previa"></div></div>
          <button type="submit">Salvar</button>
        </form>
      </details>`;
  }

  async function ligarConfig() {
    const form = $('#form-config');
    const det = $('#config');
    if (configAberta) det.open = true;
    det.ontoggle = () => (configAberta = det.open);

    form.mensagem.value = g.mensagem || (await api('/mensagem-padrao')).mensagem;
    let t;
    const previa = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const { texto } = await api('/previa', {
          metodo: 'POST',
          dados: { mensagem: form.mensagem.value, grupo: form.nome.value, dataEvento: form.dataEvento.value, valor: form.valor.value },
        });
        $('#previa').textContent = texto;
      }, 250);
    };
    form.oninput = previa;
    previa();
    form.onsubmit = (e) => {
      e.preventDefault();
      executar(
        () =>
          api(`/grupos/${id}`, {
            metodo: 'PUT',
            dados: {
              nome: form.nome.value,
              dataEvento: form.dataEvento.value,
              valor: form.valor.value,
              mensagem: form.mensagem.value,
              evitarMesmoNumero: form.evitarMesmoNumero.checked,
            },
          }),
        'Configurações salvas.'
      );
    };
  }

  let configAberta = false;
  let paresAberto = false;
  let resultado = null; // lista revelada (só fica na tela enquanto você estiver nesta página)
  desenhar();

  // Atualiza o status do WhatsApp e do envio sem apagar o que está sendo digitado.
  let ultimo = JSON.stringify([g.participantes, g.enviando, g.sorteadoEm, wa.estado, wa.qr, g.agendamentoErro]);
  timerAtualizar = setInterval(async () => {
    const [ng, nw] = await Promise.all([api(`/grupos/${id}`), api('/whatsapp')]).catch(() => []);
    if (!ng || rota !== rotaAtual) return;
    if ($('#contagem') && g.sortearEm) $('#contagem').textContent = faltam(g.sortearEm);
    const chave = JSON.stringify([ng.participantes, ng.enviando, ng.sorteadoEm, nw.estado, nw.qr, ng.agendamentoErro]);
    if (chave === ultimo) return;
    const mudouEstrutura =
      ng.sorteadoEm !== g.sorteadoEm ||
      (nw.estado === 'conectado') !== (wa.estado === 'conectado') ||
      ng.agendamentoErro !== g.agendamentoErro;
    ultimo = chave;
    g = ng;
    wa = nw;
    if (g.sorteadoEm && !mudouEstrutura) {
      // Só redesenha a lista de envio
      $('#envio').outerHTML = htmlEnvio();
      ligarEnvio();
    } else if (!g.sorteadoEm && !mudouEstrutura) {
      if ($('#wa')) {
        $('#wa').innerHTML = htmlWhatsApp(wa);
        ligarWhatsApp($('#wa'));
      }
      // Novas inscrições pelo link: atualiza só a lista (não apaga o que está sendo digitado).
      if ($('#lista-part')) {
        $('#lista-part').innerHTML = htmlListaParticipantes();
        $('#n-part').textContent = g.participantes.length;
        ligarLista();
      }
    } else {
      desenhar();
    }
  }, 2000);
}

rotear();
