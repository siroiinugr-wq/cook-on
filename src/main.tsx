import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import App from "./App";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { ConfirmProvider } from "./components/common/ConfirmDialog";
import { UnsavedProvider } from "./components/common/Unsaved";
import { applySavedBrand } from "./hooks/useBranding";

// 前回の店舗のテーマ色を、最初の描画の前に当てる（一瞬オレンジが見えるのを防ぐ）
applySavedBrand();

// 保存忘れの確認（useBlocker）はデータルーターでしか動かないので、全部の行き先を1つの "*" に入れて、中は今までどおり App の <Routes> で分ける
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <ErrorBoundary>
        <ConfirmProvider>
          <UnsavedProvider>
            <App />
          </UnsavedProvider>
        </ConfirmProvider>
      </ErrorBoundary>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
