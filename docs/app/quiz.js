const { $, $$ } = window.SceneProofApp;
const questions = window.SceneProofQuiz.questions;

const state = { index: 0, score: 0, answered: false, results: [] };

const els = {
  count: $("#quiz-count"),
  level: $("#quiz-level"),
  score: $("#quiz-score"),
  progress: $("#quiz-progress"),
  body: $("#quiz-body"),
  question: $("#quiz-question"),
  options: $("#quiz-options"),
  explain: $("#quiz-explain"),
  scoreInline: $("#quiz-score-inline"),
  next: $("#quiz-next"),
  result: $("#quiz-result"),
  resultRing: $("#result-ring"),
  resultScore: $("#result-score"),
  resultTitle: $("#result-title"),
  resultCopy: $("#result-copy"),
  review: $("#quiz-review"),
  reviewList: $("#quiz-review-list"),
  retry: $("#result-retry"),
};

const LEVELS = ["Beginner", "Intermediate", "Pro"];

function levelFor(index) {
  return LEVELS[Math.min(LEVELS.length - 1, Math.floor(index / 3))];
}

function renderQuestion() {
  const q = questions[state.index];
  state.answered = false;
  els.body.hidden = false;
  els.result.hidden = true;
  els.count.textContent = `Question ${state.index + 1} / ${questions.length}`;
  els.level.textContent = q.level;
  els.score.textContent = `${state.score} correct`;
  els.progress.style.width = `${(state.index / questions.length) * 100}%`;
  els.question.textContent = q.title;
  els.explain.hidden = true;
  els.explain.innerHTML = "";
  els.next.hidden = true;
  els.next.textContent = state.index === questions.length - 1 ? "See results" : "Next question";
  els.scoreInline.textContent = state.score;
  els.options.innerHTML = "";

  q.options.forEach((option, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiz-option";
    button.dataset.index = String(i);
    button.innerHTML = `<span class="letter">${"ABCD"[i]}</span><span>${option}</span>`;
    button.addEventListener("click", () => answer(i));
    els.options.append(button);
  });
}

function answer(choice) {
  if (state.answered) return;
  state.answered = true;
  const q = questions[state.index];
  const correct = choice === q.answer;
  if (correct) state.score += 1;
  state.results.push({ q, choice, correct });

  $$(".quiz-option", els.options).forEach((button, i) => {
    button.disabled = true;
    if (i === q.answer) button.classList.add("correct");
    else if (i === choice) button.classList.add("wrong");
  });

  els.scoreInline.textContent = state.score;
  els.score.textContent = `${state.score} correct`;
  els.explain.hidden = false;
  els.explain.innerHTML = `<strong>${correct ? "Correct" : "Not quite"}</strong> — ${q.explanation}`;
  els.next.hidden = false;
  els.next.focus({ preventScroll: true });
}

function finish() {
  els.body.hidden = true;
  els.result.hidden = false;
  els.progress.style.width = "100%";
  els.count.textContent = "Complete";
  els.level.textContent = "Results";
  const pct = Math.round((state.score / questions.length) * 100);
  els.resultRing.style.setProperty("--score", `${pct}%`);
  els.resultScore.textContent = String(state.score);
  if (state.score === questions.length) {
    els.resultTitle.textContent = "Perfect sequence";
    els.resultCopy.textContent = "Every answer correct. You understand the declarative scene, the validator, the headless check, and the proof chain. The 3D lab is the next step.";
  } else if (state.score >= 6) {
    els.resultTitle.textContent = "Launch ready";
    els.resultCopy.textContent = "Strong pass. Re-read the explanations you missed, then try the 3D lab where each correct answer grows the network.";
  } else if (state.score >= 4) {
    els.resultTitle.textContent = "Solid foundation";
    els.resultCopy.textContent = "You know the core ideas. The missed questions point at the parts worth another pass — validation, sampling, or provenance.";
  } else {
    els.resultTitle.textContent = "Worth another pass";
    els.resultCopy.textContent = "Start with the beginner guide in the README, then come back. The quiz uses the same concepts the CLI enforces on every scene.";
  }

  const missed = state.results.filter((r) => !r.correct);
  els.review.hidden = missed.length === 0;
  els.reviewList.innerHTML = "";
  for (const r of missed) {
    const item = document.createElement("li");
    item.innerHTML = `<p>${r.q.title}</p><span>Correct answer: <b>${r.q.options[r.q.answer]}</b></span>`;
    els.reviewList.append(item);
  }
  els.retry.focus({ preventScroll: true });
}

els.next.addEventListener("click", () => {
  if (state.index === questions.length - 1) finish();
  else {
    state.index += 1;
    renderQuestion();
    els.question.focus?.({ preventScroll: true });
  }
});

els.retry.addEventListener("click", () => {
  state.index = 0;
  state.score = 0;
  state.results = [];
  renderQuestion();
  els.score.textContent = "0 correct";
  els.question.focus?.({ preventScroll: true });
});

document.addEventListener("keydown", (event) => {
  if (els.result.hidden === false) return;
  const key = event.key.toLowerCase();
  const map = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
  if (key in map && !state.answered) {
    answer(map[key]);
    event.preventDefault();
    return;
  }
  if ((key === "enter" || key === " ") && state.answered && !els.next.hidden) {
    els.next.click();
    event.preventDefault();
  }
});

renderQuestion();
