/** Remove espaços extras: "  Ana   Maria " -> "Ana Maria" */
export function limparNome(nome) {
  return String(nome ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Chave usada para garantir nomes únicos no grupo.
 * Ignora maiúsculas, acentos e espaços extras: "José", "jose" e " JOSÉ " são o mesmo nome.
 */
export function chaveNome(nome) {
  return limparNome(nome)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Normaliza um telefone para só dígitos com código do país (E.164 sem "+").
 * Aceita "(11) 99999-9999", "11999999999", "+55 11 99999-9999", "011 99999-9999".
 * Números de outros países precisam começar com "+".
 * Retorna null se for inválido.
 */
export function normalizarTelefone(entrada) {
  const texto = String(entrada ?? '').trim();
  const internacional = texto.startsWith('+');
  let digitos = texto.replace(/\D/g, '');

  if (internacional) {
    return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
  }

  digitos = digitos.replace(/^0+/, '');
  if (digitos.length === 10 || digitos.length === 11) return '55' + digitos;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) return digitos;
  return null;
}

/** "5511999999999" -> "+55 (11) 99999-9999" */
export function formatarTelefone(telefone) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(telefone);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : `+${telefone}`;
}
