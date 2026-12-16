import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import Toasts from "./components/Toasts";
import { useDocumentLang } from "./i18n";
import Home from "./pages/Home";
import "./styles.css";

const Room = lazy(() => import("./pages/Room"));
const Extension = lazy(() => import("./pages/Extension"));

function App() {
  useDocumentLang();
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
      <Routes>
        <Route
          path="/room/:id"
          element={
            <Suspense fallback={<div className="min-h-dvh" />}>
              <Room />
            </Suspense>
          }
        />
        <Route
          path="/extension"
          element={
            <Suspense fallback={<div className="min-h-dvh" />}>
              <Extension />
            </Suspense>
          }
        />
        <Route path="*" element={<Home />} />
      </Routes>
      <Toasts />
    </MotionConfig>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <LazyMotion features={domAnimation}>
        <App />
      </LazyMotion>
    </BrowserRouter>
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
