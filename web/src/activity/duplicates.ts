import type { Job } from "@/lib/api";

// Short acknowledgements often repeat. Only compare completed, different requests.
export function earlierReply(job: Job | null | undefined, jobs: Job[]) {
  if (!job?.ended || job.steps.length || !job.message || !job.reply || job.reply.trim().length < 48) return;
  return jobs.find(
    (j) =>
      j.ended &&
      j.message &&
      j.message !== job.message &&
      j.reply === job.reply &&
      Date.parse(j.started) < Date.parse(job.started),
  );
}

// The only evidence here is a matching reply and an empty action log.
export function concernsWorkspace(request?: string | null) {
  return !!request && /\b(workspace|files?|folders?|directory)\b/i.test(request);
}

export function repeatTitle(request?: string | null) {
  return concernsWorkspace(request) ? "I didn’t check your workspace." : "This reply matches an earlier run.";
}
