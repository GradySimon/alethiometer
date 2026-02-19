const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});

export function formatTimestamp(timestamp: number): string {
  return dateFormatter.format(new Date(timestamp));
}

export function formatProbability(probability: number): string {
  return `${Math.round(probability)}%`;
}
