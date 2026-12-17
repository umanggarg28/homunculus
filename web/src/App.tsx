import { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ApprovalsProvider } from "@/hooks/useApprovals";
import { AgentStateProvider } from "@/state/agentState";
import { Shell } from "@/shell/Shell";
import { MemoryScreen } from "@/memory/MemoryScreen";
import { NowScreen } from "@/now/NowScreen";

type Draft = { draft: string; setDraft: React.Dispatch<React.SetStateAction<string>> };

/** Now, in the current design, at a bare `/`. History and the older views still live
 *  in the earlier shell, reached by their query or path, until they move over too.
 *  Every route the shell serves renders this one element, so moving between them keeps
 *  the shell mounted, and a replay or selection made on one survives the move. */
function Screens({ draft, setDraft }: Draft) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  if (pathname === "/" && !params.has("view") && !params.has("example"))
    return <NowScreen draft={draft} setDraft={setDraft} />;
  return <Shell draft={draft} setDraft={setDraft} />;
}

export default function App() {
  const [draft, setDraft] = useState("");
  return (
    <BrowserRouter>
      <ApprovalsProvider>
        <AgentStateProvider>
          <Routes>
            <Route path="/" element={<Screens draft={draft} setDraft={setDraft} />} />
            <Route path="/logbook" element={<Screens draft={draft} setDraft={setDraft} />} />
            <Route path="/chat" element={<Screens draft={draft} setDraft={setDraft} />} />
            <Route path="/memory/*" element={<MemoryScreen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AgentStateProvider>
      </ApprovalsProvider>
    </BrowserRouter>
  );
}
