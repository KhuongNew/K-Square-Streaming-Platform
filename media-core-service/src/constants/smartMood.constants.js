const MOOD_LABELS = Object.freeze([
  'ENERGETIC',
  'HAPPY_CHILL',
  'SAD_BALLAD',
  'FOCUS_ACOUSTIC'
]);

const MOOD_CONFIDENCE_THRESHOLD = 0.6;

const STRATEGIES = Object.freeze({
  AI_PROACTIVE_KNN: 'AI_PROACTIVE_KNN',
  PERSONALIZED: 'PERSONALIZED',
  KNOWLEDGE_OVERRIDE_COLD_START: 'KNOWLEDGE_OVERRIDE_COLD_START',
  KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE: 'KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE',
  KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK: 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK'
});

const ANTI_POISONING = Object.freeze({
  COOLDOWN_SECONDS: 60,
  BURST_MAX_PER_MINUTE: 15,
  FLIP_SPAM_SECONDS: 2
});

function resolveMaxAiModelUploadBytes() {
  const configuredMb = Number(process.env.MAX_AI_MODEL_UPLOAD_MB);
  const mb = Number.isFinite(configuredMb) && configuredMb > 0 ? configuredMb : 25;
  return Math.floor(mb * 1024 * 1024);
}

const MAX_AI_MODEL_UPLOAD_BYTES = resolveMaxAiModelUploadBytes();

const PROMPT_KEYWORDS = Object.freeze({
  ENERGETIC: [
    'energetic', 'workout', 'gym', 'run', 'running', 'cardio', 'party', 'dance', 'edm', 'hype', 'pump', 'remix', 'club', 'vinahouse', 'speed up',
    'soi dong', 'sôi động', 'tap gym', 'tập gym', 'chay bo', 'chạy bộ', 'van dong', 'vận động', 'nhay', 'nhảy', 'bung no', 'bùng nổ', 'the thao', 'thể thao',
    'tiec tung', 'tiệc tùng', 'quẩy', 'quay', 'nhac cang', 'nhạc căng', 'nang luong', 'năng lượng', 'lai xe', 'lái xe', 'hung khoi', 'hứng khởi'
  ],
  HAPPY_CHILL: [
    'happy', 'chill', 'relax', 'sunny', 'cafe', 'coffee', 'lofi', 'upbeat', 'vibe', 'feel good', 'weekend', 'morning', 'healing', 'sunset',
    'vui', 'vui ve', 'vui vẻ', 'thu gian', 'thư giãn', 'tich cuc', 'tích cực', 'nhe nhang', 'nhẹ nhàng', 'ca phe', 'cà phê', 'thoai mai', 'thoải mái',
    'cuoi tuan', 'cuối tuần', 'yeu doi', 'yêu đời', 'ngot ngao', 'ngọt ngào', 'tet', 'tết', 'du lich', 'du lịch', 'di phuot', 'đi phượt', 'buoi chieu', 'buổi chiều',
    'chua lanh', 'chữa lành', 'hoang hon', 'hoàng hôn'
  ],
  SAD_BALLAD: [
    'sad', 'ballad', 'rain', 'lonely', 'heartbreak', 'melancholy', 'cry', 'miss', 'bolero',
    'buon', 'buồn', 'mua', 'mưa', 'tam trang', 'tâm trạng', 'co don', 'cô đơn', 'tru tinh', 'trữ tình', 'lang dong', 'lắng đọng', 'chia tay', 'suy',
    'that tinh', 'thất tình', 'khoc', 'khóc', 'dem khuya', 'đêm khuya', 'nho nguoi yeu', 'nhớ người yêu', 'tam su', 'tâm sự', 'sau lang', 'sâu lắng', 'da diet', 'da diết'
  ],
  FOCUS_ACOUSTIC: [
    'focus', 'study', 'code', 'coding', 'work', 'acoustic', 'instrumental', 'piano', 'reading', 'deep', 'guitar', 'sleep',
    'tap trung', 'tập trung', 'hoc bai', 'học bài', 'lam viec', 'làm việc', 'moc', 'mộc', 'khong loi', 'không lời', 'doc sach', 'đọc sách',
    'chay deadline', 'deadline', 'ngu ngon', 'ngủ ngon', 'thien', 'thiền', 'yen tinh', 'yên tĩnh'
  ]
});

function stripDiacritics(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function normalizePromptText(value) {
  return stripDiacritics(value)
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeMoodPrompt(promptText) {
  const raw = String(promptText || '').trim();
  if (!raw) {
    return { matched: false, targetMood: null, matchedKeywords: [] };
  }

  const normalized = normalizePromptText(raw);
  const padded = ` ${normalized} `;
  let bestMood = null;
  let bestScore = 0;
  let bestMatches = [];

  for (const mood of MOOD_LABELS) {
    const seen = new Set();
    let score = 0;
    for (const kw of PROMPT_KEYWORDS[mood]) {
      const normalizedKw = normalizePromptText(kw);
      if (normalizedKw && padded.includes(` ${normalizedKw} `) && !seen.has(normalizedKw)) {
        seen.add(normalizedKw);
        // Multi-word contextual phrases carry stronger semantic intent than single tokens
        score += normalizedKw.includes(' ') ? 2.0 : 1.0;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestMood = mood;
      bestMatches = [...seen];
    }
  }

  return {
    matched: bestMatches.length > 0,
    targetMood: bestMatches.length > 0 ? bestMood : null,
    matchedKeywords: bestMatches
  };
}

module.exports = {
  MOOD_LABELS,
  MOOD_CONFIDENCE_THRESHOLD,
  STRATEGIES,
  ANTI_POISONING,
  MAX_AI_MODEL_UPLOAD_BYTES,
  PROMPT_KEYWORDS,
  decodeMoodPrompt
};
