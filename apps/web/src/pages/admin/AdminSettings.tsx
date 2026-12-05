import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useToast } from "../../components/Toast";
import { ErrorNote, Loading, PageHeader } from "../../components/ui";
import { api } from "../../lib/api";
import type { AiHealth, SystemSettings } from "../../lib/types";

export function AdminSettings() {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<{ settings: SystemSettings; ai: AiHealth | null }>("/admin/settings") });
  const [form, setForm] = useState<SystemSettings | null>(null);
  useEffect(() => {
    if (query.data) setForm(query.data.settings);
  }, [query.data]);
  const save = useMutation({
    mutationFn: () => api.put("/admin/settings", form),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admin-settings"] });
      toast("Settings saved. They apply to answers marked from now on.");
    },
  });

  if (query.isLoading || !form) return <Loading />;
  const ai = query.data?.ai;
  const set = <K extends keyof SystemSettings>(key: K, value: SystemSettings[K]) => setForm({ ...form, [key]: value });

  return (
    <>
      <PageHeader title="Marking settings" subtitle="How strictly the system routes answers to teachers, for every exam." />
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <form
          className="panel space-y-7 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div>
            <label className="label" htmlFor="threshold">
              Review threshold: {Math.round(form.reviewThreshold * 100)}%
            </label>
            <input
              id="threshold"
              type="range"
              min={0.5}
              max={0.95}
              step={0.05}
              value={form.reviewThreshold}
              onChange={(e) => set("reviewThreshold", Number(e.target.value))}
              className="w-full accent-primary"
            />
            <p className="mt-1 text-sm text-muted">
              Answers the AI is less confident about than this go to the teacher first. Higher means more answers are reviewed by hand.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="passes">
              Marking passes per answer
            </label>
            <select id="passes" className="field w-40" value={form.gradingPasses} onChange={(e) => set("gradingPasses", Number(e.target.value))}>
              {[1, 3, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 3 ? "(recommended)" : ""}
                </option>
              ))}
            </select>
            <p className="mt-1 text-sm text-muted">Each pass judges every rubric point with the order shuffled; disagreement between passes lowers confidence.</p>
          </div>
          <div>
            <label className="label" htmlFor="split">
              Default way to split uploads by student
            </label>
            <select
              id="split"
              className="field w-80"
              value={form.defaultSplitMode ?? "cover"}
              onChange={(e) => set("defaultSplitMode", e.target.value as SystemSettings["defaultSplitMode"])}
            >
              <option value="cover">Read the cover pages (recommended)</option>
              <option value="qr">QR cover sheets</option>
              <option value="pages">Every N pages</option>
            </select>
            <p className="mt-1 text-sm text-muted">Teachers can still choose for each upload.</p>
          </div>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-primary"
              checked={form.aiCacheEnabled ?? true}
              onChange={(e) => set("aiCacheEnabled", e.target.checked)}
            />
            <span>
              <span className="font-medium text-text">Reuse saved AI answers</span>
              <span className="block text-sm text-muted">
                Reading the same page or marking the same answer again (same model, same rubric) reuses the saved result instead of
                asking the AI again. Saves the free daily limit. "Mark again" on an answer always asks the AI afresh.
              </span>
            </span>
          </label>
          <div>
            <label className="label" htmlFor="inst">
              Institution name
            </label>
            <input id="inst" className="field" value={form.institutionName} onChange={(e) => set("institutionName", e.target.value)} />
          </div>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={form.allowRegistration} onChange={(e) => set("allowRegistration", e.target.checked)} />
            <span>
              <span className="font-medium text-text">Teachers can create their own accounts</span>
              <span className="block text-sm text-muted">Turn off to create every account from the Users page.</span>
            </span>
          </label>
          <ErrorNote error={save.error} />
          <button className="btn-primary" disabled={save.isPending}>
            Save settings
          </button>
        </form>

        <aside className="panel h-fit p-5 text-sm">
          <h2 className="text-lg font-bold text-ink">AI configuration</h2>
          <p className="mt-1 text-muted">Set in the AI service's environment (.env), not here, so API keys never pass through the browser.</p>
          {ai ? (
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-muted">Model</dt>
              <dd className="font-mono">{ai.provider === "fake" ? "stand-in (no key)" : `${ai.provider}:${ai.model}`}</dd>
              <dt className="text-muted">Second reader</dt>
              <dd className="font-mono">
                {ai.second_reader}
                {ai.second_reader_model ? ` (${ai.second_reader_model})` : ""}
              </dd>
              <dt className="text-muted">Judge</dt>
              <dd className="font-mono">{ai.judge_provider}</dd>
              <dt className="text-muted">Embeddings</dt>
              <dd className="font-mono">{ai.embedding_provider}</dd>
              <dt className="text-muted">Prompts</dt>
              <dd className="font-mono text-xs">{Object.values(ai.prompts).join(", ")}</dd>
            </dl>
          ) : (
            <p className="mt-4 text-mark">The AI service is not reachable.</p>
          )}
        </aside>
      </div>
    </>
  );
}
