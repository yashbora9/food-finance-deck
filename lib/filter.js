const WORDS = [
  "fuck","shit","bitch","asshole","bastard","dick","cock","pussy","cunt","slut","whore",
  "nigger","nigga","faggot","retard","rape","nazi","hitler",
  "scheisse","scheiße","scheiss","arschloch","fotze","hurensohn","wichser","schwuchtel",
  "missgeburt","miststück","fick","ficken","ficker","hure","nutte","schwanz","titten",
  "kanake","spasti","mongo"
];

const RE = new RegExp("\\b(" + WORDS.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "ig");

export function cleanText(input, max = 80) {
  let s = String(input || "").replace(/\s+/g, " ").trim().slice(0, max);
  s = s.replace(/[<>]/g, "");
  return s;
}

export function isProfane(text) {
  RE.lastIndex = 0;
  return RE.test(String(text || ""));
}

export function moderateText(text, enabled) {
  const cleaned = cleanText(text, 80);
  if (!cleaned) return { text: "", blocked: false };
  if (enabled && isProfane(cleaned)) return { text: "", blocked: true };
  return { text: cleaned, blocked: false };
}

export function cleanNick(input) {
  return cleanText(input, 24).replace(/[^\p{L}\p{N} .'-]/gu, "").trim();
}
