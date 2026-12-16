import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import Toasts from "./components/Toasts";
import { useDocumentLang } from "./i18n";
import Home from "./pages/Home";
import "./styles.css";

const Room = lazy(() => import("./pages/Room"));

function App() {
  useDocumentLang();
  return (
    <>
      <Routes>
        <Route
          path="/room/:id"
          element={
            <Suspense fallback={<div className="min-h-dvh" />}>
              <Room />
            </Suspense>
          }
        />
        <Route path="*" element={<Home />} />
      </Routes>
      <Toasts />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
