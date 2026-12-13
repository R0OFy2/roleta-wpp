import { randomInt } from 'node:crypto';

export class ErroSorteio extends Error {}

function embaralhar(lista) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Sorteia o amigo oculto.
 *
 * @param {{id: string, telefone: string}[]} participantes
 * @param {{deId: string, paraId: string}[]} restricoes  "deId não pode tirar paraId"
 * @param {{evitarMesmoNumero?: boolean, fixos?: {deId: string, paraId: string}[]}} opcoes
 *   evitarMesmoNumero: quem divide o mesmo WhatsApp (ex.: mãe e filho) não se tira,
 *   porque o dono do celular veria a mensagem do outro e a surpresa acabaria.
 *   fixos: pares escolhidos pelo organizador ("deId tira paraId"). Valem mais que as
 *   restrições; o resto continua aleatório.
 * @returns {Map<string, string>} id de quem dá -> id de quem recebe
 */
export function sortear(participantes, restricoes = [], { evitarMesmoNumero = false, fixos = [] } = {}) {
  const n = participantes.length;
  if (n < 3) throw new ErroSorteio('São necessários pelo menos 3 participantes.');

  const ids = participantes.map((p) => p.id);
  const proibido = new Set(restricoes.map((r) => `${r.deId}>${r.paraId}`));
  if (evitarMesmoNumero) {
    for (const a of participantes) {
      for (const b of participantes) {
        if (a.id !== b.id && a.telefone === b.telefone) proibido.add(`${a.id}>${b.id}`);
      }
    }
  }
  const fixoDe = new Map(fixos.map((f) => [f.deId, f.paraId]));
  const recebeFixo = new Set(fixos.map((f) => f.paraId));
  const pode = (de, para) => {
    if (de === para) return false;
    if (fixoDe.has(de)) return fixoDe.get(de) === para; // par escolhido pelo organizador
    if (recebeFixo.has(para)) return false; // já tem quem tire essa pessoa
    return !proibido.has(`${de}>${para}`);
  };

  // 1ª tentativa: um ciclo único (A→B→C→…→A). Evita duplas que se tiram entre si.
  for (let t = 0; t < 5000; t++) {
    const ordem = embaralhar(ids);
    if (ordem.every((de, i) => pode(de, ordem[(i + 1) % n]))) {
      return new Map(ordem.map((de, i) => [de, ordem[(i + 1) % n]]));
    }
  }

  // 2ª tentativa: com muitas restrições, aceita qualquer combinação válida (backtracking aleatório).
  const resultado = new Map();
  const usados = new Set();
  let passos = 0;
  const ordemDe = embaralhar(ids);

  const buscar = (i) => {
    if (++passos > 2_000_000) return false;
    if (i === n) return true;
    const de = ordemDe[i];
    for (const para of embaralhar(ids)) {
      if (usados.has(para) || !pode(de, para)) continue;
      usados.add(para);
      resultado.set(de, para);
      if (buscar(i + 1)) return true;
      usados.delete(para);
      resultado.delete(de);
    }
    return false;
  };

  if (buscar(0)) return resultado;
  throw new ErroSorteio(
    'Não é possível sortear com essas restrições e pares definidos. Remova alguns ou adicione participantes.'
  );
}
