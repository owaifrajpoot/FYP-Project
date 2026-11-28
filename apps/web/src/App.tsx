import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";

import { Layout } from "./components/Layout";
import { useCurrentUser } from "./lib/auth";
import { DashboardPage } from "./pages/DashboardPage";
import { ExamPage } from "./pages/ExamPage";
import { GradePage } from "./pages/GradePage";
import { RubricPage } from "./pages/RubricPage";
import { SignInPage } from "./pages/SignInPage";

function RequireAuth({ children }: { children: ReactNode }) {
  const { data: user, isLoading } = useCurrentUser();
  const location = useLocation();
  if (isLoading) return <p className="p-8 text-ink-faint">Loading…</p>;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return <Layout user={user}>{children}</Layout>;
}

export function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/" element={<RequireAuth><DashboardPage /></RequireAuth>} />
      <Route path="/exams/:examId" element={<RequireAuth><ExamPage /></RequireAuth>} />
      <Route path="/exams/:examId/questions/:questionId/rubric" element={<RequireAuth><RubricPage /></RequireAuth>} />
      <Route path="/exams/:examId/questions/:questionId/grade" element={<RequireAuth><GradePage /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
