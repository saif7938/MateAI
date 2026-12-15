"""Error analysis of the AI retriever on the test set (Assignment 3, Q4(c)).
Reads reports/eval/test-final-per-query.csv + eval-data/dev-v1.1.json; writes reports/eval/error-analysis.json.
Usage: python3 Backend/scripts/eval/error-analysis.py"""
import csv, json, re, collections, os
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..')
rows = list(csv.DictReader(open(os.path.join(ROOT, 'reports/eval/test-final-per-query.csv'))))
dev = json.load(open(os.path.join(ROOT, 'eval-data/dev-v1.1.json')))['data']
paras, qinfo = [], {}
for a in dev:
    for p in a['paragraphs']:
        pid = f'p{len(paras)}'; paras.append({'article': a['title'], 'text': p['context']})
        for qa in p['qas']:
            qinfo[qa['id']] = {'q': qa['question'], 'answer': qa['answers'][0]['text'], 'start': qa['answers'][0]['answer_start']}
def r(v): return None if v in ('', 'null', None) else int(v)
def rr(v): return 0 if v is None or v > 20 else 1 / v
for x in rows:
    for k in ['rank_bm25', 'rank_dense', 'rank_rrf', 'rank_deployed']: x[k] = r(x[k])
    x.update(qinfo[x['qid']])
n = len(rows)
oracle = sum(max(rr(x['rank_bm25']), rr(x['rank_dense'])) for x in rows) / n
bm25 = sum(rr(x['rank_bm25']) for x in rows) / n
dense_err = [x for x in rows if x['top1Dense'] != x['gold']]
def category(x):
    top = paras[int(x['top1Dense'][1:])]; gold = paras[int(x['gold'][1:])]
    words_before = len(gold['text'][:x['start']].split())
    if words_before > 190: return 'answer beyond model input limit (truncation)'
    if re.search(r'\d', x['q']) or re.search(r'\d', x['answer']): return 'number/date/exact value'
    if top['article'] == gold['article']: return 'same-article neighbour (topic match, wrong passage)'
    return 'rare name or term matched to a different article'
cats = collections.Counter(category(x) for x in dense_err)
# AI-caused regressions: BM25 had it at rank 1, the RRF hybrid did not
regress = [x for x in rows if x['rank_bm25'] == 1 and (x['rank_deployed'] or 99) > 1]
regress_cats = collections.Counter(category(x) if x['top1Dense'] != x['gold'] else 'dense right, fusion order changed' for x in regress)
gains = [x for x in rows if (x['rank_bm25'] or 99) > 1 and x['rank_deployed'] == 1]
def ex(x):
    gold = paras[int(x['gold'][1:])]; top = paras[int(x['top1Dense'][1:])]
    return {'qid': x['qid'], 'question': x['q'], 'answer': x['answer'], 'goldArticle': gold['article'], 'denseTop1Article': top['article'],
            'denseTop1Excerpt': top['text'][:160], 'goldCos': float(x['goldCos']), 'top1Cos': float(x['top1DenseCos']),
            'rank_bm25': x['rank_bm25'], 'rank_dense': x['rank_dense'], 'rank_hybrid': x['rank_deployed'], 'overlap': float(x['overlap']),
            'category': category(x), 'answerWordPos': len(gold['text'][:x['start']].split()), 'goldWords': len(gold['text'].split())}
examples = {}
for c in cats:
    pool = [x for x in regress if x['top1Dense'] != x['gold'] and category(x) == c]
    pool.sort(key=lambda x: x['qid'])
    examples[c] = [ex(x) for x in pool[:3]]
out = {'n': n, 'bm25MRR': bm25, 'oracleMaxBm25Dense': oracle, 'oracleGain': oracle - bm25,
       'denseTop1Errors': len(dense_err), 'denseErrorCategories': cats.most_common(),
       'hybridRegressions': len(regress), 'hybridRegressionCategories': regress_cats.most_common(), 'hybridGains': len(gains),
       'examples': examples}
json.dump(out, open(os.path.join(ROOT, 'reports/eval/error-analysis.json'), 'w'), indent=2)
print(json.dumps({k: v for k, v in out.items() if k != 'examples'}, indent=1))
for c, exs in examples.items():
    print('\n##', c)
    for e in exs: print(' -', e['question'], '| gold:', e['goldArticle'], '| dense top1:', e['denseTop1Article'], '| cos', e['goldCos'], e['top1Cos'], '| ranks', e['rank_bm25'], e['rank_dense'], e['rank_hybrid'], '| ansPos', e['answerWordPos'], '/', e['goldWords'])
