// Entiende un gasto dictado a Siri: "12,50 en gasolina", "Mercadona 34 euros", "ayer 8€ café"…
// Lógica pura (sin Supabase), la usa la ruta /api/finanzas/gasto.

/** Palabras clave → categoría de gasto (las de EXPENSE_CATEGORIES). La primera que aparezca gana. */
const KEYWORDS: [string, string[]][] = [
  ["Supermercado", ["mercadona", "lidl", "carrefour", "aldi", "alcampo", "eroski", "hipercor", "covirán", "coviran", "supermercado", "súper", "super", "compra", "frutería", "fruteria", "fruta"]],
  ["Desayunos y comida para llevar", ["desayuno", "desayunos", "yuno", "café", "cafe", "tostada", "tostadas", "churros", "napolitana", "cookie", "para llevar", "kebab", "pizza", "hamburguesa", "burger", "sushi", "glovo", "just eat", "uber eats"]],
  ["Bares y restaurantes", ["bar", "bares", "pub", "cerveza", "cervezas", "birra", "birras", "caña", "cañas", "copa", "copas", "copera", "tapas", "vino", "discoteca", "restaurante", "cena", "comida", "almuerzo", "menú", "menu"]],
  ["Transporte", ["gasolina", "gasoil", "gasóleo", "diesel", "diésel", "combustible", "parking", "aparcamiento", "metro", "bus", "autobús", "autobus", "alsa", "taxi", "uber", "cabify", "bolt", "tren", "renfe", "ave", "peaje", "itv", "taller"]],
  ["Deporte", ["gimnasio", "gym", "garmin", "suplementos", "suplementación", "suplementacion", "proteína", "proteina", "bici", "bicicleta", "carrera", "dorsal", "natación", "natacion", "piscina", "decathlon"]],
  ["Cuidado personal", ["barbería", "barberia", "peluquería", "peluqueria", "corte", "pelo"]],
  ["Viajes", ["hotel", "vuelo", "avión", "avion", "airbnb", "booking", "viaje"]],
  ["Ocio", ["cine", "concierto", "entradas", "entrada", "fiesta", "museo", "teatro", "juego", "videojuego", "ps5", "play"]],
  ["Suscripciones", ["netflix", "spotify", "hbo", "max", "disney", "prime", "icloud", "youtube", "claude", "chatgpt", "suscripción", "suscripcion"]],
  ["Ropa", ["ropa", "zapatillas", "zapatos", "camiseta", "pantalón", "pantalon", "chaqueta", "jersey", "zara"]],
  ["Salud", ["farmacia", "médico", "medico", "dentista", "fisio", "fisioterapeuta", "óptica", "optica"]],
  ["Facturas", ["luz", "agua", "internet", "fibra", "móvil", "movil", "teléfono", "telefono", "factura"]],
  ["Vivienda", ["alquiler", "comunidad", "piso"]],
  ["Regalos", ["regalo", "regalos", "cumpleaños", "flores"]],
  ["Formación", ["curso", "libro", "libros", "academia", "matrícula", "matricula"]],
  ["Tecnología", ["cargador", "auriculares", "ordenador", "portátil", "portatil", "monitor", "iphone"]],
  ["Compras", ["amazon", "aliexpress", "shein"]],
];

/** Palabras de relleno que Siri suele dejar en el texto dictado. */
// Sin \b: en JavaScript \b no entiende las letras con tilde ("gasté", "pagué").
const END = String.raw`(?=\s|$)`;
const FILLER = new RegExp(String.raw`^(?:me\s+he\s+gastado|he\s+gastado|me\s+gasté|gasté|gaste|gasto\s+de|gasto|he\s+pagado|pagué|pague|pagado|apunta|apuntar|añade|añadir)${END}\s*`, "i");
const CONNECTORS = "en|de|del|por|para|a|al|el|la|los|las|un|una";
const CONNECTOR = new RegExp(String.raw`^(?:${CONNECTORS})${END}\s*`, "i");
const TRAILING_CONNECTOR = new RegExp(String.raw`\s+(?:${CONNECTORS})$`, "i");

/** "12,50" → 12.5; "1.250,50" → 1250.5; "12.5" → 12.5; "1.250" → 1250. */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/\s/g, "");
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** Adivina la categoría por palabras clave del concepto; null si no hay ninguna. */
export function guessCategory(text: string | null): string | null {
  if (!text) return null;
  const words = ` ${text.toLowerCase().replace(/[.,;:!?¡¿()"']/g, " ")} `;
  for (const [category, keys] of KEYWORDS) {
    if (keys.some((k) => words.includes(` ${k} `))) return category;
  }
  return null;
}

/**
 * Saca importe, concepto y si era "ayer" de un texto dictado.
 * "Gasté 12,50 euros en gasolina" → { amount: 12.5, description: "Gasolina", yesterday: false }.
 */
export function parseExpenseText(text: string): { amount: number | null; description: string | null; yesterday: boolean; method: string | null } {
  let t = ` ${text.trim()} `;
  const yesterday = /\sayer\s/i.test(t);
  t = t.replace(/\s(?:de\s+)?ayer\s/gi, " ");
  // "con Pluxee", "con la tarjeta comedor" → se paga con la tarjeta comedor.
  const PLUXEE_RE = /\s(?:(?:con|por)\s+)?(?:(?:la|el)\s+)?(?:pluxee|plux[ie]|tarjeta\s+(?:comedor|restaurante)|ticket\s+restaurante)(?=\s)/gi;
  const method = PLUXEE_RE.test(t) ? "Pluxee" : null;
  t = t.replace(PLUXEE_RE, " ");

  // El importe: el número que lleva "€"/"euros"; si ninguno lo lleva, el que tiene decimales; si no, el último
  // ("2 cervezas 6 euros" → 6; "cena 35" → 35). Los demás números se quedan en el concepto.
  const nums = [...t.matchAll(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*(?:€|euros?|eur|pavos)(?=\s|$|[.,;!?]))?/gi)];
  const m = nums.find((n) => n[2]) ?? nums.find((n) => /[.,]\d{1,2}$/.test(n[1])) ?? nums.at(-1);
  const amount = m ? parseAmount(m[1]) : null;
  if (m) t = t.slice(0, m.index) + " " + t.slice(m.index! + m[0].length);
  t = t.replace(/(?:^|\s)(?:euros?|eur|pavos)(?=\s|$)|€/gi, " ").replace(/\s+/g, " ").trim();

  // Quita el relleno del principio ("gasté", "en", "de"…) y la puntuación de los bordes.
  t = t.replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, "");
  for (let i = 0; i < 4; i++) t = t.replace(FILLER, "").replace(CONNECTOR, "").replace(TRAILING_CONNECTOR, "");
  t = t.replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, "");
  const description = t ? t.charAt(0).toUpperCase() + t.slice(1) : null;
  return { amount, description, yesterday, method };
}
