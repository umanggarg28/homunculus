export function Mark() {
  return (
    <svg className="mark lb-brand" viewBox="0 0 32 32" aria-hidden="true">
      <path fill="var(--signal)" d="M16 1 30 8.7v14.6L16 31 2 23.3V8.7Z" />
      <path fill="var(--on-signal)" d="M8 9 11 7.5V14l10-5v-2l3 1.6v14L21 24v-8l-10 5v3l-3-1.6Z" />
      <path fill="var(--glint)" d="M11 14l10-5v3l-10 5Z" />
    </svg>
  );
}
