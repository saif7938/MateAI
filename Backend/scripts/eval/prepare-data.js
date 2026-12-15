/**
 * Builds the Assignment 3 evaluation sets from SQuAD v1.1 (seed 42).
 *
 *   TEST       = full SQuAD dev set: 2,067 paragraphs (48 articles), all 10,570 questions
 *                (the Assignment 1 pilot used 500 of these questions)
 *   VALIDATION = 20 articles sampled from SQuAD train (separate corpus, no overlap with dev),
 *                1,000 of their questions; used ONLY to choose thresholds and the fusion constant
 *   TRAINING   = none: all-MiniLM-L6-v2 is used pre-trained, BM25 has no learned parameters
 *
 * Each question also gets derived query forms (see makeForms) so we can report
 * results by input group. Output: eval-data/test.json, eval-data/validation.json
 *
 *   node scripts/eval/prepare-data.js
 */
const fs = require('fs');
const path = require('path');
const { tokenize } = require('../../services/search/textUtils');
const { mulberry32, shuffle } = require('./random');

const ROOT = path.join(__dirname, '..', '..', '..', 'eval-data');
const SOURCES = {
  dev: 'https://raw.githubusercontent.com/rajpurkar/SQuAD-explorer/master/dataset/dev-v1.1.json',
  train: 'https://raw.githubusercontent.com/rajpurkar/SQuAD-explorer/master/dataset/train-v1.1.json'
};
const SEED = 42;

const load = async (name) => {
  const file = path.join(ROOT, `${name}-v1.1.json`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(ROOT, { recursive: true });
    const res = await fetch(SOURCES[name]);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')).data;
};

const questionWord = (q) => {
  const m = q.toLowerCase().match(/\b(what|which|who|whom|whose|when|where|why|how)\b/);
  if (!m) return 'other';
  return ['whom', 'whose'].includes(m[1]) ? 'who' : m[1];
};

/** Derived query forms: how a student might type the same need. */
const makeForms = (question, rand) => {
  const content = tokenize(question);
  const longest = [...content].sort((a, b) => b.length - a.length || a.localeCompare(b))[0] || content[0] || '';
  // typo: delete one interior character of one content word with >= 5 letters
  const words = question.split(' ');
  const candidates = words.map((w, i) => [w, i]).filter(([w]) => /^[A-Za-z]{5,}$/.test(w.replace(/[?,.]$/, '')));
  let typo = question;
  if (candidates.length) {
    const [word, index] = candidates[Math.floor(rand() * candidates.length)];
    const pos = 1 + Math.floor(rand() * (word.length - 2));
    const copy = [...words];
    copy[index] = word.slice(0, pos) + word.slice(pos + 1);
    typo = copy.join(' ');
  }
  return { question, keyword: longest, keywords3: content.slice(0, 3).join(' '), typo };
};

const build = (articles, { maxQuestions = Infinity, rand }) => {
  const paragraphs = [];
  const queries = [];
  articles.forEach((article) => {
    article.paragraphs.forEach((p) => {
      const pid = `p${paragraphs.length}`;
      paragraphs.push({ id: pid, article: article.title, text: p.context });
      const ptokens = new Set(tokenize(p.context));
      p.qas.forEach((qa) => {
        const qtokens = [...new Set(tokenize(qa.question))];
        const overlap = qtokens.length ? qtokens.filter((t) => ptokens.has(t)).length / qtokens.length : 0;
        queries.push({
          qid: qa.id,
          gold: pid,
          article: article.title,
          qword: questionWord(qa.question),
          overlap: Number(overlap.toFixed(3)),
          forms: makeForms(qa.question.trim(), rand)
        });
      });
    });
  });
  const picked = Number.isFinite(maxQuestions) ? shuffle(queries, rand).slice(0, maxQuestions) : queries;
  return { paragraphs, queries: picked };
};

(async () => {
  const rand = mulberry32(SEED);
  const dev = await load('dev');
  const train = await load('train');
  const test = build(dev, { rand });
  const valArticles = shuffle(train, mulberry32(SEED)).slice(0, 20);
  const validation = build(valArticles, { maxQuestions: 1000, rand: mulberry32(SEED + 1) });
  fs.writeFileSync(path.join(ROOT, 'test.json'), JSON.stringify({ seed: SEED, source: 'SQuAD v1.1 dev', ...test }));
  fs.writeFileSync(
    path.join(ROOT, 'validation.json'),
    JSON.stringify({ seed: SEED, source: 'SQuAD v1.1 train (20 articles)', ...validation })
  );
  const devTitles = new Set(dev.map((a) => a.title));
  console.log(
    JSON.stringify(
      {
        test: { articles: dev.length, paragraphs: test.paragraphs.length, queries: test.queries.length },
        validation: {
          articles: valArticles.length,
          paragraphs: validation.paragraphs.length,
          queries: validation.queries.length,
          overlapWithTestArticles: valArticles.filter((a) => devTitles.has(a.title)).length
        }
      },
      null,
      2
    )
  );
})();
