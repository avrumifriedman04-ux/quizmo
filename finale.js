import { TRAITS } from './data.js';

const pct = x => Math.round(x * 100) + '%';

// Turns raw results into the list of finale slides. Deterministic, so the TV
// and the admin phone always agree on slide order.
export function buildFinale(R) {
  const qs = R.questions;
  const qById = Object.fromEntries(qs.map(q => [q.id, q]));
  const players = [...R.players].sort((a, b) => a.name.localeCompare(b.name));
  const pName = Object.fromEntries(players.map(p => [p.id, p.name]));
  const ans = {}; // player -> question -> answer
  const byQ = {}; // question -> [answers]
  for (const a of R.answers) {
    (ans[a.p] ||= {})[a.q] = a;
    (byQ[a.q] ||= []).push(a);
  }
  // counts + top choice per question
  const counts = {}, tops = {};
  for (const q of qs) {
    const c = new Array(q.options.length).fill(0);
    for (const a of byQ[q.id] || []) c[a.c]++;
    counts[q.id] = c;
    const mx = Math.max(0, ...c);
    tops[q.id] = new Set(c.map((v, i) => (v === mx && mx > 0 ? i : -1)).filter(i => i >= 0));
  }
  const isRight = a => {
    const q = qById[a.q];
    return q.kind === 'mc' ? a.c === q.correct : tops[q.id].has(a.c);
  };

  // scores
  const scores = players.map(p => ({
    id: p.id, name: p.name,
    score: Object.values(ans[p.id] || {}).reduce((s, a) => s + (isRight(a) ? 1000 : 0), 0),
  })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  const slides = [];
  slides.push({ type: 'intro' });
  slides.push({ type: 'podium', top: scores.slice(0, 3), all: scores });

  const awards = [];
  // pair stats
  const pairs = [];
  for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) {
    const A = ans[players[i].id] || {}, B = ans[players[j].id] || {};
    const common = Object.keys(A).filter(q => B[q]);
    if (common.length < 3) continue;
    const same = common.filter(q => A[q].c === B[q].c).length;
    pairs.push({ a: players[i].name, b: players[j].name, r: same / common.length, n: common.length, same });
  }
  if (pairs.length) {
    const best = [...pairs].sort((x, y) => y.r - x.r || y.n - x.n)[0];
    awards.push({ type: 'award', emoji: '💞', title: 'Soulmates', names: [best.a, best.b],
      line: `Answered the same on ${best.same} out of ${best.n} questions (${pct(best.r)}). Same brain, two bodies.` });
    const worst = [...pairs].sort((x, y) => x.r - y.r || y.n - x.n)[0];
    if (pairs.length > 1 && worst.r < best.r) {
      awards.push({ type: 'award', emoji: '⚡', title: 'Total Opposites', names: [worst.a, worst.b],
        line: worst.same === 0 ? `Agreed on absolutely nothing. Not one question out of ${worst.n}.`
          : `Agreed on only ${worst.same} out of ${worst.n}. Keep them apart at the table.` });
    }
  }
  // rebel & sheep (opinion questions)
  const opinion = qs.filter(q => q.kind !== 'mc').map(q => q.id);
  const useQs = opinion.length >= 3 ? opinion : qs.map(q => q.id);
  const conform = players.map(p => {
    const mine = useQs.map(q => ans[p.id]?.[q]).filter(Boolean).filter(a => (byQ[a.q] || []).length >= 3);
    return { name: p.name, n: mine.length, r: mine.length ? mine.filter(a => tops[a.q].has(a.c)).length / mine.length : 0 };
  }).filter(x => x.n >= 3);
  if (conform.length >= 3) {
    const rebel = [...conform].sort((a, b) => a.r - b.r || a.name.localeCompare(b.name))[0];
    const sheep = [...conform].sort((a, b) => b.r - a.r || a.name.localeCompare(b.name))[0];
    if (rebel.r < sheep.r) {
      awards.push({ type: 'award', emoji: '🤘', title: 'The Rebel', names: [rebel.name],
        line: `Went against the crowd ${pct(1 - rebel.r)} of the time. Does their own thing.` });
      awards.push({ type: 'award', emoji: '🐑', title: 'The Sheep', names: [sheep.name],
        line: `Agreed with the majority ${pct(sheep.r)} of the time. Baaa.` });
    }
  }
  // lone wolf moments
  const lone = [];
  for (const q of qs) {
    if (q.kind === 'mc') continue;
    const list = byQ[q.id] || [];
    if (list.length < 4) continue;
    counts[q.id].forEach((v, i) => {
      if (v === 1) {
        const who = list.find(a => a.c === i);
        lone.push({ name: pName[who.p], q: q.text, opt: q.options[i].text, total: list.length });
      }
    });
  }
  lone.slice(0, 2).forEach(l => awards.push({ type: 'award', emoji: '🐺', title: 'Lone Wolf', names: [l.name],
    line: `Out of ${l.total} people, only ${l.name} said "${l.opt}" to "${l.q}"` }));
  // voted for themselves
  const selfv = players.map(p => ({ name: p.name, n: p.person_id ? Object.values(ans[p.id] || {}).filter(a => {
    const q = qById[a.q]; return q.kind === 'people' && q.options[a.c]?.person_id === p.person_id; }).length : 0 }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))[0];
  if (selfv && selfv.n >= 1) awards.push({ type: 'award', emoji: '🙋', title: 'Self-Voter', names: [selfv.name],
    line: selfv.n === 1 ? `Voted for themselves once. We saw that.` : `Voted for themselves ${selfv.n} times. Confidence is key.` });
  // speed
  const speed = players.map(p => {
    const list = Object.values(ans[p.id] || {});
    return { name: p.name, n: list.length, avg: list.reduce((s, a) => s + a.ms, 0) / (list.length || 1),
      panic: list.filter(a => qById[a.q].time_limit * 1000 - a.ms < 2500).length };
  });
  const fast = speed.filter(s => s.n >= 3).sort((a, b) => a.avg - b.avg)[0];
  if (fast) awards.push({ type: 'award', emoji: '⚡', title: 'Speed Demon', names: [fast.name],
    line: `Answered in ${(fast.avg / 1000).toFixed(1)} seconds on average. Did they even read the question?` });
  const panic = [...speed].sort((a, b) => b.panic - a.panic || a.name.localeCompare(b.name))[0];
  if (panic && panic.panic >= 2) awards.push({ type: 'award', emoji: '😱', title: 'Last-Second Panicker', names: [panic.name],
    line: `Answered ${panic.panic} times in the final 2 seconds. Living dangerously.` });
  // ghost
  const ghost = speed.map(s => ({ ...s, missed: qs.length - s.n })).sort((a, b) => b.missed - a.missed || a.name.localeCompare(b.name))[0];
  if (ghost && ghost.missed >= 2) awards.push({ type: 'award', emoji: '👻', title: 'The Ghost', names: [ghost.name],
    line: `Skipped ${ghost.missed} out of ${qs.length} questions. Were they even here?` });
  slides.push(...awards);

  // personalities
  const people = computePersonalities(R, counts);
  if (people.length) {
    slides.push({ type: 'pintro' });
    people.forEach(p => slides.push({ type: 'person', ...p }));
    slides.push({ type: 'pgrid', people });
  }
  slides.push({ type: 'end', winner: scores[0] });
  return { slides, scores, people };
}

export function computePersonalities(R, countsIn) {
  const people = R.people || [];
  const peopleQs = R.questions.filter(q => q.kind === 'people');
  if (!people.length || !peopleQs.length) return [];
  const counts = countsIn || Object.fromEntries(R.questions.map(q => {
    const c = new Array(q.options.length).fill(0);
    R.answers.filter(a => a.q === q.id).forEach(a => c[a.c]++);
    return [q.id, c];
  }));
  const res = {};
  for (const p of people) res[p.id] = { id: p.id, name: p.name, traits: {}, byTrait: {}, votes: 0 };
  for (const q of peopleQs) {
    const c = counts[q.id];
    const total = c.reduce((s, v) => s + v, 0);
    if (!total) continue;
    q.options.forEach((o, i) => {
      const r = res[o.person_id];
      if (!r || !c[i]) return;
      const share = c[i] / total;
      r.votes += c[i];
      for (const t of q.traits || []) if (TRAITS[t]) {
        r.traits[t] = (r.traits[t] || 0) + share;
        (r.byTrait[t] ||= []).push({ share, q: q.text });
      }
    });
  }
  // Give people different titles where possible: strongest (person, trait) pairs first.
  const all = Object.values(res);
  const pairs = [];
  for (const r of all) for (const [t, v] of Object.entries(r.traits)) pairs.push({ r, t, v });
  pairs.sort((a, b) => b.v - a.v || a.r.name.localeCompare(b.r.name) || a.t.localeCompare(b.t));
  const used = new Set(), title = {};
  for (const x of pairs) if (!title[x.r.id] && !used.has(x.t)) { title[x.r.id] = x.t; used.add(x.t); }
  for (const r of all) if (!title[r.id] && Object.keys(r.traits).length) {
    title[r.id] = Object.entries(r.traits).sort((a, b) => b[1] - a[1])[0][0];
  }
  return all.map(r => {
    const t = title[r.id];
    if (!t) return { name: r.name, id: r.id, emoji: '🕵️', title: 'The Mystery', line: 'Nobody suspected them of anything. Very suspicious.', also: [], best: null };
    const others = Object.entries(r.traits).filter(([k]) => k !== t).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => TRAITS[k].title);
    // headline: their strongest vote on a question that matches the title
    const hl = (r.byTrait[t] || []).sort((a, b) => b.share - a.share)[0];
    return {
      name: r.name, id: r.id, emoji: TRAITS[t].emoji, title: TRAITS[t].title, line: TRAITS[t].line, also: others,
      best: hl && hl.share >= 0.25 ? `${pct(hl.share)} voted them ${hl.q.replace(/^Who's |^Who is /i, '').replace(/\?$/, '')}` : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
