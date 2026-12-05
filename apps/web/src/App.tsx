import type { ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";

import { AppShell } from "./components/AppShell";
import { Loading } from "./components/ui";
import { useCurrentUser } from "./lib/auth";
import { AccountSettings } from "./pages/AccountSettings";
import { HelpPage } from "./pages/Help";
import { AdminAudit } from "./pages/admin/AdminAudit";
import { AdminOverview } from "./pages/admin/AdminOverview";
import { AdminSettings } from "./pages/admin/AdminSettings";
import { AdminUsers } from "./pages/admin/AdminUsers";
import { Landing } from "./pages/public/Landing";
import { SignIn } from "./pages/public/SignIn";
import { AnswerSheets } from "./pages/teacher/AnswerSheets";
import { Dashboard } from "./pages/teacher/Dashboard";
import { Exams } from "./pages/teacher/Exams";
import { Activity } from "./pages/teacher/exam/Activity";
import { Consistency } from "./pages/teacher/exam/Consistency";
import { ExamIndexRedirect, ExamLayout } from "./pages/teacher/exam/ExamLayout";
import { Identity } from "./pages/teacher/exam/Identity";
import { Questions } from "./pages/teacher/exam/Questions";
import { Results } from "./pages/teacher/exam/Results";
import { Review } from "./pages/teacher/exam/Review";
import { RubricEditor } from "./pages/teacher/exam/RubricEditor";
import { Scripts } from "./pages/teacher/exam/Scripts";
import { Students } from "./pages/teacher/exam/Students";
import { ScriptReview } from "./pages/teacher/ScriptReview";

function RequireAuth({ children, admin = false, bare = false }: { children: ReactNode; admin?: boolean; bare?: boolean }) {
  const { data: user, isLoading } = useCurrentUser();
  const location = useLocation();
  if (isLoading) return <Loading />;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (admin && user.role !== "admin") return <Navigate to="/dashboard" replace />;
  return bare ? children : <AppShell user={user}>{children}</AppShell>;
}

function NotFound() {
  return (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div>
        <p className="font-display text-6xl font-extrabold text-line-strong">404</p>
        <p className="mt-2 text-lg font-semibold">This page doesn't exist.</p>
        <Link to="/dashboard" className="btn-primary mt-6">
          Go to the dashboard
        </Link>
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/register" element={<SignIn mode="register" />} />

      <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/exams" element={<RequireAuth><Exams /></RequireAuth>} />
      <Route path="/exams/:examId" element={<RequireAuth><ExamLayout /></RequireAuth>}>
        <Route index element={<ExamIndexRedirect />} />
        <Route path="questions" element={<Questions />} />
        <Route path="questions/:questionId/rubric" element={<RubricEditor />} />
        <Route path="students" element={<Students />} />
        <Route path="scripts" element={<Scripts />} />
        <Route path="identity" element={<Identity />} />
        <Route path="review" element={<Review />} />
        <Route path="consistency" element={<Consistency />} />
        <Route path="results" element={<Results />} />
        <Route path="activity" element={<Activity />} />
      </Route>
      <Route path="/exams/:examId/scripts/:scriptId" element={<RequireAuth><ScriptReview /></RequireAuth>} />
      <Route path="/exams/:examId/answer-sheets" element={<RequireAuth bare><AnswerSheets /></RequireAuth>} />

      <Route path="/admin" element={<RequireAuth admin><AdminOverview /></RequireAuth>} />
      <Route path="/admin/users" element={<RequireAuth admin><AdminUsers /></RequireAuth>} />
      <Route path="/admin/settings" element={<RequireAuth admin><AdminSettings /></RequireAuth>} />
      <Route path="/admin/audit" element={<RequireAuth admin><AdminAudit /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><AccountSettings /></RequireAuth>} />
      <Route path="/help" element={<RequireAuth><HelpPage /></RequireAuth>} />
      <Route path="*" element={<RequireAuth><NotFound /></RequireAuth>} />
    </Routes>
  );
}
