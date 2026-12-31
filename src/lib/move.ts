// Indices identify physical rows, not display ranks. Moving onto a tie
// passes the entire group, leaving the other members together.
export function moveDestination(ties: readonly number[], from: number, to: number) {
  if (to > from) {
    while (to + 1 < ties.length && ties[to + 1] === ties[to]) to++;
  } else if (to < from) {
    while (to > 0 && ties[to - 1] === ties[to]) to--;
  }
  return to;
}
