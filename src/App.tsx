// 画面の行き先。ログイン → メール確認 → 店舗づくり → 本体（AI経理の App.tsx と同じ順）
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useMatch } from "react-router-dom";
import { useSession } from "./hooks/useSession";
import { useBranding } from "./hooks/useBranding";
import { readInvite } from "./lib/invite";
import { loadCurrentOrg, saveCurrentOrg } from "./lib/currentOrg";
import { OrgProvider } from "./contexts/OrgContext";
import { CreditToastProvider } from "./components/common/useCreditAction";
import { Layout } from "./components/common/Layout";
import { LoginPage } from "./pages/LoginPage";
import { NicknameGate } from "./components/common/Nickname";
import { RecipesPage } from "./pages/RecipesPage";
import { useOrgCtx } from "./contexts/OrgContext";
import { lazyPage, preloadPages } from "./lib/lazyPage";

// 最初に開くログインとレシピの一覧だけ一緒に読み、ほかの画面は開いたときに読む
const VerifyEmailPage = lazyPage(() => import("./pages/VerifyEmailPage"), "VerifyEmailPage");
const OnboardingPage = lazyPage(() => import("./pages/OnboardingPage"), "OnboardingPage");
const InvitePage = lazyPage(() => import("./pages/InvitePage"), "InvitePage");
const RecipeDetailPage = lazyPage(() => import("./pages/RecipeDetailPage"), "RecipeDetailPage");
const RecipeEditPage = lazyPage(() => import("./pages/RecipeEditPage"), "RecipeEditPage");
const WorkModePage = lazyPage(() => import("./pages/WorkModePage"), "WorkModePage");
const LabelPage = lazyPage(() => import("./pages/LabelPage"), "LabelPage");
const LabelsPage = lazyPage(() => import("./pages/LabelsPage"), "LabelsPage");
const PopsPage = lazyPage(() => import("./pages/PopsPage"), "PopsPage");
const IngredientsPage = lazyPage(() => import("./pages/IngredientsPage"), "IngredientsPage");
const PackagingPage = lazyPage(() => import("./pages/PackagingPage"), "PackagingPage");
const ProductsPage = lazyPage(() => import("./pages/ProductsPage"), "ProductsPage");
const ImportPage = lazyPage(() => import("./pages/ImportPage"), "ImportPage");
const ImportPreviewPage = lazyPage(() => import("./pages/ImportPreviewPage"), "ImportPreviewPage");
const ImportPhotosPage = lazyPage(() => import("./pages/ImportPhotosPage"), "ImportPhotosPage");
const CreditsPage = lazyPage(() => import("./pages/CreditsPage"), "CreditsPage");
const SettingsPage = lazyPage(() => import("./pages/SettingsPage"), "SettingsPage");
const TidyPage = lazyPage(() => import("./pages/TidyPage"), "TidyPage");
const AdminSuggestionsPage = lazyPage(() => import("./pages/AdminSuggestionsPage"), "AdminSuggestionsPage");
const InvoicePhotosPage = lazyPage(() => import("./pages/InvoicePhotosPage"), "InvoicePhotosPage");
const TodoPage = lazyPage(() => import("./pages/TodoPage"), "TodoPage");
const NavPage = lazyPage(() => import("./pages/NavPage"), "NavPage");

const Loading = () => <p className="p-10 text-center text-muted">読み込み中…</p>;

export default function App() {
  return <Suspense fallback={<Loading />}><Gate /></Suspense>;
}

function Gate() {
  const s = useSession();
  const inviting = useMatch("/invite/:orgId/:token");
  const orgIds = Object.keys(s.orgs);
  // いま開いている店舗。前回選んだ店舗を覚えておき、所属が外れていたら最初の店舗にする
  const [picked, setPicked] = useState<string | null>(loadCurrentOrg);
  const current = picked && picked in s.orgs ? picked : orgIds[0] ?? null;
  const select = (id: string) => {
    saveCurrentOrg(id);
    setPicked(id);
  };

  if (s.loading) return <Loading />;
  // 招待リンクはログイン前でも開ける（ログイン・確認・参加の案内はこの画面の中で行う）
  if (inviting) return <Routes><Route path="/invite/:orgId/:token" element={<InvitePage session={s} onJoined={select} />} /></Routes>;
  if (!s.user) return <LoginPage />;
  if (s.user.needsVerify) return <VerifyEmailPage email={s.user.email} />;
  // 招待の途中でログインしてきた人は、店舗を作る前に参加画面へ戻す
  const pending = readInvite();
  if (pending) return <Navigate to={`/invite/${pending}`} replace />;
  if (!current) return <OnboardingPage onCreated={select} />;

  const role = s.orgs[current];
  return (
    // ニックネームがまだの人は、入る前に1回だけ決めてもらう（メールアドレスはほかの人に見せない決まり）
    <NicknameGate orgId={current} uid={s.user.uid} isAdmin={role === "owner" || role === "admin"}>
      {/* key：店舗を切り替えたら画面を作り直す。前の店舗の一覧・打ちかけの内容が、新しい店舗に書き込まれないように */}
      <OrgProvider key={current} orgId={current} uid={s.user.uid} email={s.user.email} orgs={s.orgs} select={select}>
        <CreditToastProvider>
          <Main orgId={current} onCreated={select} />
        </CreditToastProvider>
      </OrgProvider>
    </NicknameGate>
  );
}

/** 経営の情報の画面（仕入れ・包装資材・クレジットの記録・データの整理）。スタッフ・見るだけはレシピの一覧へ戻す */
function MoneyOnly({ children }: { children: ReactNode }) {
  return useOrgCtx().seeMoney ? <>{children}</> : <Navigate to="/" replace />;
}

function Main({ orgId, onCreated }: { orgId: string; onCreated: (id: string) => void }) {
  const brand = useBranding(orgId);
  useEffect(preloadPages, []);
  return (
    <Routes>
      {/* 作業モードとラベル印刷は、下の入口や見出しを出さない（画面いっぱいに使う） */}
      <Route path="/recipes/:id/work" element={<WorkModePage />} />
      <Route path="/recipes/:id/label" element={<LabelPage />} />
      <Route path="/labels" element={<LabelsPage />} />
      <Route path="/pops" element={<PopsPage />} />
      <Route path="/new-store" element={<OnboardingPage onCreated={onCreated} canGoBack />} />
      <Route path="*" element={
        <Layout brand={brand}>
          <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<RecipesPage />} />
            <Route path="/recipes/new" element={<RecipeEditPage />} />
            <Route path="/recipes/:id" element={<RecipeDetailPage />} />
            <Route path="/recipes/:id/edit" element={<RecipeEditPage />} />
            <Route path="/ingredients" element={<IngredientsPage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/packaging" element={<MoneyOnly><PackagingPage /></MoneyOnly>} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/import/photos" element={<ImportPhotosPage />} />
            <Route path="/import/:importId" element={<ImportPreviewPage />} />
            <Route path="/credits" element={<MoneyOnly><CreditsPage /></MoneyOnly>} />
            <Route path="/tidy" element={<MoneyOnly><TidyPage /></MoneyOnly>} />
            <Route path="/todo" element={<TodoPage />} />
            <Route path="/guide" element={<NavPage />} />
            <Route path="/admin/suggestions" element={<AdminSuggestionsPage />} />
            <Route path="/ingredients/invoices" element={<MoneyOnly><InvoicePhotosPage /></MoneyOnly>} />
            <Route path="/settings" element={<SettingsPage brand={brand} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </Layout>
      } />
    </Routes>
  );
}
