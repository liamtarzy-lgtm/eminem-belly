// Replay a handful of votes on every tap. Undo just removes the latest vote,
// including after a tie or multiple comparisons for the same song.
export const placementScript = `
function place(votes) {
  const groups = [[0]];
  let next = 1, low = 0, high = 1;
  for (const vote of votes) {
    const mid = Math.floor((low + high) / 2);
    if (vote === "tie") {
      groups[mid].push(next);
    } else {
      if (vote === "challenger") high = mid;
      else low = mid + 1;
      if (low < high) continue;
      groups.splice(low, 0, [next]);
    }
    next++;
    low = 0;
    high = groups.length;
  }
  return { groups, next, opponent: groups[Math.floor((low + high) / 2)] };
}
`;

// Artist and song data stay in the HTML. No user input is inserted into JS.
export const roundScript = String.raw`
${placementScript}
const byId = id => document.getElementById(id);
const songs = [...document.querySelectorAll("template")].map(t => t.content);
const rankingLabel = songs.length === 5 ? "top five" : "ranking";
const title = index => songs[index].querySelector("strong").textContent;
const votes = [];
let shareText;

function render() {
  const { groups, next, opponent } = place(votes);
  const done = next === songs.length;
  const wasDone = !byId("result").hidden;
  byId("match").hidden = done;
  byId("result").hidden = !done;
  byId("replay").hidden = !done;
  byId("undo").disabled = !votes.length;
  byId("notice").textContent = "";
  byId("manual").hidden = true;
  byId("heading").textContent = done ? "Your " + rankingLabel : "Which song wins?";
  byId("progress").textContent = done ? "Complete" : "Song " + (next + 1) + " of " + songs.length;
  document.querySelectorAll(".meter i").forEach((step, i) => {
    step.className = i < next ? "placed" : i === next ? "active" : "";
  });
  if (done !== wasDone) byId("heading").focus({ preventScroll: true });

  if (!done) {
    byId("challenger").replaceChildren(songs[next].cloneNode(true));
    byId("opponent").replaceChildren(songs[opponent[0]].cloneNode(true));
    if (opponent.length > 1) {
      byId("opponent").querySelector("small").textContent =
        "Tied with " + opponent.slice(1).map(title).join(", ");
    }
    return;
  }

  const ranking = byId("ranking");
  ranking.replaceChildren();
  const lines = ["My " + byId("name").textContent + " " + rankingLabel + " on SongRanker"];
  for (const group of groups) {
    const rank = ranking.children.length + 1;
    for (const index of group) {
      const row = document.createElement("li");
      const number = document.createElement("b");
      number.textContent = rank + (group.length > 1 ? "=" : "");
      if (rank === 1) row.className = "winner";
      row.append(number, songs[index].cloneNode(true));
      ranking.append(row);
      lines.push(rank + ". " + title(index));
    }
  }
  shareText = lines.join("\n") + "\n\nHow would you rank them?";
}

for (const choice of ["challenger", "opponent", "tie"]) {
  byId(choice).onclick = () => { votes.push(choice); render(); };
}
byId("undo").onclick = () => { votes.pop(); render(); };
byId("replay").onclick = () => { votes.length = 0; render(); };
byId("share").onclick = async () => {
  const url = document.querySelector("link[rel=canonical]").href;
  const text = shareText;
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  const full = text + "\n" + url;
  try {
    await navigator.clipboard.writeText(full);
    byId("notice").textContent = "Ranking and challenge link copied.";
  } catch {
    const field = byId("manual");
    field.value = full;
    field.hidden = false;
    field.select();
    byId("notice").textContent = "Copy your ranking and challenge link below.";
  }
};
render();
`;
