/* ============================================================
   Tigres — Modelo de notas por jogador (0–10)
   Modelo transparente, sensível à posição, minutos e resultado.
   Usar: computeRatings(data) -> { porJornada: {num:[...]}, media: [...] }
         rateJornada(data, jornada) -> [{nome,pos,min,nota}]  (ordenado desc)
   Cada nota também disponível via rateOne(player, ctx).
   ============================================================ */

/* ---------- Parâmetros do modelo (afináveis) ---------- */
const RATING_CONFIG = {
  BASE: 4.0,
  MIN: 4.0,
  MAX: 10.0,

  // Positivos comuns (todas as posições)
  golo: 2.0,
  assistencia: 1.5,
  passeFinalizacao: 0.5,
  dribleOk: 0.35,
  remateFora: 0.20,      // remate não à baliza (fora/bloqueado)
  remateForaPorPos: { DC: 0.05 }, // exceções por posição ao remateFora
  remateBaliza: 0.40,    // remate à baliza (substitui, NÃO acumula com remateFora)

  // Positivos por posição (aplicados às estatísticas relevantes)
  porPosicao: {
    GR: { defesas: 0.8, desarmes: 0.30, cruzamentos: 0.10 },
    DC: { desarmes: 0.26, cruzamentos: 0.10 },
    LD: { desarmes: 0.28, cruzamentos: 0.30 },
    MD: { desarmes: 0.30, cruzamentos: 0.15 },
    MC: { desarmes: 0.35, cruzamentos: 0.15 },
    EX: { cruzamentos: 0.30, desarmes: 0.35 },
    PL: { desarmes: 0.35, cruzamentos: 0.15 },
  },

  // Negativos: passes errados (PE) e perdas de bola (PB) por grupo posicional
  pePorGrupo: {
    GR: { pe: 0.32, pb: 1.00 },
    DC: { pe: 0.30, pb: 0.35 },
    LD: { pe: 0.26, pb: 0.30 },
    MD: { pe: 0.16, pb: 0.20 },
    MC: { pe: 0.16, pb: 0.17 },
    EX: { pe: 0.12, pb: 0.10 },
    PL: { pe: 0.12, pb: 0.10 },
  },
  // Falta cometida (por posição): EX/PL mais leve
  faltaPorPos: { GR: 0.10, DC: 0.10, LD: 0.10, MD: 0.10, MC: 0.10, EX: 0.06, PL: 0.06 },
  // Drible falhado (por posição): MC/EX/PL mais leve
  dribleFalhadoPorPos: { GR: 0.12, DC: 0.12, LD: 0.12, MD: 0.12, MC: 0.05, EX: 0.05, PL: 0.05 },

  // Golos sofridos (× fração de minutos jogados)
  golosSofridos: { GR: 0.7, DC: 0.6, LD: 0.5, MD: 0.3, MC: 0.3, EX: 0.2, PL: 0 },
  // Cada golo sofrido a mais tira menos que o anterior: 1.º golo × 1, 2.º × 0,75, 3.º × 0,56, ...
  golosSofridosDecai: 0.75,
  // Cada defesa a mais vale menos que a anterior: 1.ª × 1, 2.ª × 0,75, 3.ª × 0,56, ...
  defesasDecai: 0.75,

  // Penálti cometido
  penalti: 1.0,
  // Cartão vermelho (evento "Cartão vermelho Tigres" com o jogador)
  vermelho: 1.0,

  // Clean sheet (0 golos sofridos individuais), × fração de minutos
  // Bónus de baliza a zeros desligado (decisão da equipa): 0 para todas as posições
  cleanSheet: { GR: 0, DC: 0, LD: 0, MD: 0, MC: 0, EX: 0, PL: 0 },

  // Ajuste por minutos: regressa parcialmente à base
  // fator = minutosPesoBase + minutosPesoVar * min(1, min/minutosPlenos)
  minutosPesoBase: 0.82,
  minutosPesoVar: 0.18,
  minutosPlenos: 50,

  // Desconto extra para cameos muito curtos (≤25 min) SEM impacto claro
  poucosMinutos: 25,
  poucosMinutosMult: 0.85,
  // "impacto" isenta do desconto: golo, assistência, passe p/ finalização, ou muitos desarmes
  impactoDesarmes: 6,
};

/* ---------- Overrides de posição por jogo ---------- */
/* Chave: "<numeroJornada>|<nome>" -> posição textual (como nas Listas) */
const POS_OVERRIDE = {
  "1|Branco": "Defesa Central",
  "1|Rodrigo": "Lateral Esquerdo",
  "2|Rodrigo": "Lateral Esquerdo",
  "2|Paulinho": "Defesa Central",
  "3|Dentes": "Lateral Direito",
  "5|Dentes": "Lateral Esquerdo",
  "7|Dentes": "Lateral Esquerdo",
  "7|Jacob": "Lateral Esquerdo",
  "7|Simão": "Lateral Direito",
  "8|Dentes": "Lateral Esquerdo",
  "8|Branco": "Defesa Central",
  "8|Fonseca": "Defesa Central",
  "8|Rodrigo": "Lateral Esquerdo",
  "8|Jacob": "Lateral Esquerdo",
  "9|Branco": "Medio Defensivo",
  "9|Tigrão": "Avançado",
  "9|Fonseca": "Lateral Direito",
  "9|Jacob": "Extremo Direito",
  "9|Cascais": "Medio",
  "10|Branco": "Defesa Central",
  "10|Stijn": "Lateral Direito",
  "10|Jacob": "Extremo Direito",
  "10|Dentes": "Lateral Esquerdo",
  "10|Fonseca": "Defesa Central",
  "11|Branco": "Medio Defensivo",
  "11|Jacob": "Extremo Direito",
  "11|Cascais": "Medio",
  "12|Branco": "Defesa Central",
  "12|Miguel Lima": "Lateral Esquerdo",
  "12|Simão": "Lateral Direito",
  "13|Branco": "Medio Defensivo",
  "13|Dentes": "Lateral Esquerdo",
  "13|Simão": "Lateral Direito",
};

/* ---------- Jogadores que mudaram de posição durante o jogo ----------
   Chave: "<numeroJornada>|<nome>" -> [[posição, minutos, golosSofridos?], ...]
   A nota é a média das notas em cada posição, pesada pelos minutos.
   Se cada parte indicar os golos sofridos, cada golo pesa só o valor da posição em que o jogador estava. */
const POS_DIVIDIDA = {
  "9|Dentes": [["Lateral Esquerdo", 40, 0], ["Medio", 40, 3]],
  "9|Afonso": [["Medio", 40, 0], ["Medio Defensivo", 40, 3]],
  "11|Fonseca": [["Lateral Direito", 40, 2], ["Avançado", 40, 2]],
};

/* ---------- Posição habitual por jogador (vale para todos os jogos) ----------
   Sobrepõe-se à posição da folha Listas; um override por jogo acima tem prioridade. */
const POS_JOGADOR = {
  "Miguel Cruz": "Medio Defensivo",
};

/* ---------- Jogadores que NÃO sofreram golo em cada jornada ----------
   Golos são da equipa; quando um jogador não estava em campo no(s) golo(s)
   sofrido(s), não leva a penalização e ganha o bónus de clean sheet.
   Chave: numero da jornada -> lista de nomes. */
const SEM_GOLO_SOFRIDO = {
  3: ["Dentes", "Luis", "Afonso", "Jacob", "Tigrão"],
};

/* ---------- Golos sofridos com o jogador em campo (quando se sabe ao certo) ----------
   Chave: numero da jornada -> { nome: golos }. Quem não estiver na lista sofre todos os golos do jogo.
   Como a contagem já reflete o tempo em campo, NÃO se multiplica pela fração de minutos.
   0 golos = não leva penalização e ganha o bónus de clean sheet (este sim × minutos). */
const GOLOS_SOFRIDOS_JOGADOR = {
  9: { Branco: 0, Paulinho: 0, Stijn: 2, Rodrigo: 2, "Simão": 2, Leo: 2 },
  10: { Sergio: 0, "Miguel Cruz": 2, "Ze Miguel": 2, Paulinho: 2, "Miguel Lima": 2, Fonseca: 1, Jacob: 2, Dentes: 2, Afonso: 2, Cascais: 2 },
  11: { "Nuno G": 2, Luis: 2 },
  12: { Stijn: 5, "Nuno G": 2, "Miguel Lima": 4, Jacob: 1, Rodrigo: 4, Fonseca: 2 },
  13: { Jacob: 0, Luis: 0, "Miguel Lima": 0, Afonso: 0 },
};

/* ---------- Posição textual -> papel curto ---------- */
function roleOf(posStr) {
  const s = (posStr || "").toLowerCase();
  if (s.includes("guarda")) return "GR";
  if (s.includes("extremo")) return "EX";
  if (s.includes("ponta") || s.includes("avançado") || s.includes("avancado")) return "PL";
  if (s.includes("lateral") || s.includes("ala")) return "LD";
  if (s.includes("medio defensivo")) return "MD";
  if (s.includes("medio")) return "MC";
  if (s.includes("defesa central")) return "DC";
  return "MC"; // por defeito, médio
}

/* Posição efetiva de um jogador num jogo (respeita overrides) */
function posOf(data, numero, nome) {
  return POS_OVERRIDE[`${numero}|${nome}`] || POS_JOGADOR[nome] || data?.listas?.posicoes?.[nome] || "";
}

/* Peso total de n golos sofridos com desconto gradual: 1 + d + d² + ... (n termos) */
function pesoGolos(n, d, inicio = 0) {
  let s = 0;
  for (let k = inicio; k < inicio + n; k++) s += Math.pow(d ?? 1, k);
  return s;
}

function hasImpact(p, C) {
  return (p.golos > 0) || (p.assistencias > 0) || (p.passeFinalizacao > 0) || ((p.desarmes || 0) >= C.impactoDesarmes);
}

/* ---------- Nota de um jogador ----------
   ctx: { golosSofridos, golosExatos:bool, penaltis:{nome:n}, remBaliza:{nome:n}, vermelhos:{nome:n}, posStr, semGolo:bool }
   rateRaw devolve a nota antes dos limites 4–10 (para poder fazer médias entre posições). */
function rateRaw(p, ctx, C = RATING_CONFIG) {
  const r = roleOf(ctx.posStr);
  let s = C.BASE;
  const g = p.golos || 0, a = p.assistencias || 0, pf = p.passeFinalizacao || 0,
        des = p.desarmes || 0, def = p.defesas || 0, db = p.driblesBemSucedidos || 0,
        dfl = p.driblesFalhados || 0, cru = p.cruzamentosBemSucedidos || 0, pe = p.passesErrados || 0,
        pb = p.perdasBola || 0, flt = p.faltas || 0, rem = p.remates || 0, min = p.minutos || 0;

  // Golos sofridos individuais: 0 se o jogador não estava em campo no golo
  const gsInd = ctx.semGolo ? 0 : (ctx.golosSofridos || 0);

  // Remates: à baliza (dos eventos) valem mais e NÃO acumulam com o remate normal
  const ab = Math.min(ctx.remBaliza?.[p.nome] || 0, rem);
  const fora = Math.max(0, rem - ab);

  // Positivos comuns
  s += g * C.golo + a * C.assistencia + pf * C.passeFinalizacao + db * C.dribleOk;
  s += fora * (C.remateForaPorPos?.[r] ?? C.remateFora) + ab * C.remateBaliza;

  // Positivos por posição
  const pp = C.porPosicao[r] || {};
  if (pp.defesas) s += pp.defesas * pesoGolos(def, C.defesasDecai);
  if (pp.desarmes) s += des * pp.desarmes;
  if (pp.cruzamentos) s += cru * pp.cruzamentos;
  if (pp.dribleOk) s += db * pp.dribleOk;
  if (pp.passeFinalizacao) s += pf * pp.passeFinalizacao;
  if (pp.remates) s += rem * pp.remates;

  // Negativos PE / PB por grupo
  const w = C.pePorGrupo[r] || { pe: 0.16, pb: 0.19 };
  s -= pe * w.pe + pb * w.pb;
  s -= flt * (C.faltaPorPos[r] ?? 0.10) + dfl * (C.dribleFalhadoPorPos[r] ?? 0.12);

  // Golos sofridos (× minutos, exceto quando a contagem por jogador é exata).
  // ctx.ajusteGolos (posição dividida com golos por parte) substitui golos sofridos + clean sheet.
  const wGS = C.golosSofridos[r] ?? 0;
  if (ctx.ajusteGolos == null) s -= wGS * pesoGolos(gsInd, C.golosSofridosDecai) * (ctx.golosExatos ? 1 : Math.min(1, min / 80));
  else s += ctx.ajusteGolos;

  // Penálti cometido
  s -= (ctx.penaltis?.[p.nome] || 0) * C.penalti;

  // Cartão vermelho
  s -= (ctx.vermelhos?.[p.nome] || 0) * (C.vermelho ?? 0);

  // Clean sheet (quando não sofreu golo — a nível individual)
  if (ctx.ajusteGolos == null && gsInd === 0) {
    const cs = C.cleanSheet[r] ?? 0;
    s += cs * Math.min(1, min / 80);
  }

  // Ajuste base por minutos
  const frac = Math.min(1, min / C.minutosPlenos);
  s = C.BASE + (s - C.BASE) * (C.minutosPesoBase + C.minutosPesoVar * frac);

  // Desconto extra para cameos muito curtos sem impacto
  if (min <= C.poucosMinutos && !hasImpact(p, C)) {
    s = C.BASE + (s - C.BASE) * C.poucosMinutosMult;
  }

  return s;
}
function rateOne(p, ctx, C = RATING_CONFIG) {
  return Math.max(C.MIN, Math.min(C.MAX, rateRaw(p, ctx, C)));
}

/* Contadores a partir dos eventos da jornada */
function eventCounts(jornada) {
  const penaltis = {}, remBaliza = {}, vermelhos = {};
  for (const e of (jornada.eventos || [])) {
    if (e.acao === "Penalti feito" && e.jogador) penaltis[e.jogador] = (penaltis[e.jogador] || 0) + 1;
    if (e.acao === "Cartão vermelho Tigres" && e.jogador) vermelhos[e.jogador] = (vermelhos[e.jogador] || 0) + 1;
    // remate à baliza em qualquer zona ("Remate à baliza", "... de dentro de area", "... fora de area")
    if (/^remate à baliza/i.test(e.acao || "") && e.jogador) remBaliza[e.jogador] = (remBaliza[e.jogador] || 0) + 1;
  }
  return { penaltis, remBaliza, vermelhos };
}

/* Nota de todos os jogadores de uma jornada (ordenado desc) */
function rateJornada(data, jornada, C = RATING_CONFIG) {
  const golosSofridos = +(jornada.matchStats?.Resultado?.adversario ?? 0);
  const { penaltis, remBaliza, vermelhos } = eventCounts(jornada);
  const semGoloSet = new Set(SEM_GOLO_SOFRIDO[jornada.numero] || []);
  const gsJog = GOLOS_SOFRIDOS_JOGADOR[jornada.numero] || null;
  return (jornada.players || []).map((p) => {
    const gs = gsJog ? (gsJog[p.nome] ?? golosSofridos) : golosSofridos;
    const base = { golosSofridos: gs, golosExatos: !!gsJog, penaltis, remBaliza, vermelhos, semGolo: semGoloSet.has(p.nome) };
    const div = POS_DIVIDIDA[`${jornada.numero}|${p.nome}`];
    if (div) {
      const tot = div.reduce((s, [, m]) => s + m, 0);
      if (div.every((x) => typeof x[2] === "number")) {
        const gsTot = div.reduce((s, x) => s + x[2], 0);
        let k = 0;
        base.ajusteGolos = gsTot > 0
          ? -div.reduce((s, [posStr, , g]) => { const v = (C.golosSofridos[roleOf(posStr)] ?? 0) * pesoGolos(g, C.golosSofridosDecai, k); k += g; return s + v; }, 0)
          : div.reduce((s, [posStr, m]) => s + (C.cleanSheet[roleOf(posStr)] ?? 0) * (m / 80), 0);
      }
      const raw = div.reduce((s, [posStr, m]) => s + rateRaw(p, { ...base, posStr }, C) * m, 0) / tot;
      const nota = Math.max(C.MIN, Math.min(C.MAX, raw));
      return { nome: p.nome, pos: div.map(([posStr]) => roleOf(posStr)).join("/"), min: p.minutos || 0, nota: +nota.toFixed(1) };
    }
    const posStr = posOf(data, jornada.numero, p.nome);
    return { nome: p.nome, pos: roleOf(posStr), min: p.minutos || 0, nota: +rateOne(p, { ...base, posStr }, C).toFixed(1) };
  }).sort((a, b) => b.nota - a.nota);
}

/* Notas de todas as jornadas + média da época por jogador.
   A média só conta os jogos em que o jogador jogou (convocado com 0 minutos não entra). */
function computeRatings(data, C = RATING_CONFIG) {
  const porJornada = {}, somas = {};
  for (const j of (data.jornadas || [])) {
    const rows = rateJornada(data, j, C);
    porJornada[j.numero] = rows;
    for (const row of rows) {
      if (!(row.min > 0)) continue;
      const acc = (somas[row.nome] ||= { nome: row.nome, total: 0, jogos: 0 });
      acc.total += row.nota; acc.jogos++;
    }
  }
  const media = Object.values(somas)
    .map((x) => ({ nome: x.nome, media: +(x.total / x.jogos).toFixed(2), jogos: x.jogos }))
    .sort((a, b) => b.media - a.media);
  return { porJornada, media };
}

/* Export para browser (app.js) e para módulos */
if (typeof window !== "undefined") {
  window.TigresRatings = { RATING_CONFIG, POS_OVERRIDE, POS_DIVIDIDA, SEM_GOLO_SOFRIDO, GOLOS_SOFRIDOS_JOGADOR, roleOf, rateOne, rateJornada, computeRatings };
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { RATING_CONFIG, POS_OVERRIDE, POS_DIVIDIDA, SEM_GOLO_SOFRIDO, GOLOS_SOFRIDOS_JOGADOR, roleOf, rateOne, rateRaw, rateJornada, computeRatings };
}
