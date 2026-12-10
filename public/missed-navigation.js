// Both grading modules supply the missed question numbers in paper order.
export function updateNextMissed(button, missed, currentNumber, retry) {
  const next = missed.find(number => number > currentNumber);
  const last = missed.length > 0 && currentNumber === missed[missed.length - 1];
  button.hidden = next === undefined && !last;
  button.disabled = next === undefined;
  button.textContent = last ? '最后一道错题' : '下一道错题';
  button.title = next === undefined ? '' : `重做第 ${next} 题`;
  button.onclick = next === undefined ? null : () => retry(next);
}
