import { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ApprovalsProvider } from "@/hooks/useApprovals";
import { AgentStateProvider } from "@/state/agentState";
import { Shell } from "@/shell/Shell";
import { MemoryScreen } from "@/memory/MemoryScreen";

export default function App() {
  const [draft, setDraft] = useState("");
  return (
    <BrowserRouter>
      <ApprovalsProvider>
        <AgentStateProvider>
          <Routes>
            <Route path="/" element={<Shell draft={draft} setDraft={setDraft} />} />
            <Route path="/chat" element={<Shell draft={draft} setDraft={setDraft} />} />
            <Route path="/memory/*" element={<MemoryScreen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AgentStateProvider>
      </ApprovalsProvider>
    </BrowserRouter>
  );
}
