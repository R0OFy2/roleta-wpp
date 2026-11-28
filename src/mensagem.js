export const MENSAGEM_PADRAO = [
  '🎁 *Amigo Oculto {grupo}*',
  '',
  'Olá, *{nome}*! O sorteio foi feito.',
  '',
  'Você tirou: *{amigo}* 🤫',
  '',
  '📅 Data: {data}',
  '💰 Valor sugerido: {valor}',
  '',
  'Não conte pra ninguém!',
].join('\n');

function formatarData(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso ?? '';
}

/**
 * Monta a mensagem trocando {nome}, {amigo}, {grupo}, {data} e {valor}.
 * Linhas com um campo vazio (ex.: sem data definida) são removidas.
 */
export function montarMensagem(modelo, { nome, amigo, grupo, data, valor }) {
  const valores = { nome, amigo, grupo, data: formatarData(data), valor };
  const linhas = (modelo || MENSAGEM_PADRAO).split('\n');
  const saida = [];
  for (const linha of linhas) {
    let vazio = false;
    const nova = linha.replace(/\{(nome|amigo|grupo|data|valor)\}/g, (_, chave) => {
      const v = String(valores[chave] ?? '').trim();
      if (!v) vazio = true;
      return v;
    });
    if (!vazio) saida.push(nova);
  }
  return saida.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
