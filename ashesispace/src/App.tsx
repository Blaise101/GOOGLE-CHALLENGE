import { useCallback, useEffect, useState } from "react";
import {
  Download,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  User as UserIcon,
  X,
} from "lucide-react";
import type {
  Building,
  DashboardSummary,
  RoomStatus,
  RoomType,
  RoomView,
} from "../shared/types";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { ToastProvider, useToast } from "./context/ToastContext";
import { api } from "./lib/api";
import { formatTimeOnly } from "./lib/format";
import { AuthModal } from "./components/AuthModal";
import { HomePage } from "./pages/HomePage";
import { DiscoverPage } from "./pages/DiscoverPage";
import { RoomDetailsPage } from "./pages/RoomDetailsPage";
import { ReservationsPage } from "./pages/ReservationsPage";
import { AdminPage } from "./pages/AdminPage";

type Route =
  | { page: "home" }
  | {
      page: "discover";
      search?: string;
      roomType?: RoomType | "";
      status?: RoomStatus | "";
    }
  | { page: "room"; roomId: string }
  | { page: "reservations" }
  | { page: "admin" };

function parseHashRoute(): Route {
  const hash = window.location.hash.replace(/^#/, "") || "/";
  if (hash.startsWith("/rooms/")) {
    const id = decodeURIComponent(hash.slice("/rooms/".length));
    if (id) return { page: "room", roomId: id };
  }
  if (hash === "/discover") return { page: "discover" };
  if (hash === "/reservations") return { page: "reservations" };
  if (hash === "/admin") return { page: "admin" };
  return { page: "home" };
}

function CampusSpaceShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [route, setRoute] = useState<Route>(() => parseHashRoute());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<
    "login" | "register" | "claim-admin"
  >("login");

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [availableRooms, setAvailableRooms] = useState<RoomView[]>([]);
  const [recentRooms, setRecentRooms] = useState<RoomView[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    const onHashChange = () => setRoute(parseHashRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback((next: Route) => {
    setRoute(next);
    setMobileNavOpen(false);
    let targetHash = "#/";
    if (next.page === "discover") targetHash = "#/discover";
    else if (next.page === "room")
      targetHash = `#/rooms/${encodeURIComponent(next.roomId)}`;
    else if (next.page === "reservations") targetHash = "#/reservations";
    else if (next.page === "admin") targetHash = "#/admin";

    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const fetchSnapshot = useCallback(async (manual = false) => {
    if (manual) setSyncing(true);
    try {
      const [sumRes, bldRes, availRes, recentRes] = await Promise.all([
        api.getSummary(),
        api.getBuildings(),
        api.getRooms({ status: "AVAILABLE", sort: "verified", pageSize: 12 }),
        api.getRooms({ sort: "verified", pageSize: 8 }),
      ]);
      setSummary(sumRes);
      setBuildings(bldRes.items);
      setAvailableRooms(availRes.items);
      setRecentRooms(recentRes.items);
      setSyncError(null);
      if (manual) {
        setRefreshSignal((s) => s + 1);
      }
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : "Unable to refresh live availability.",
      );
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  // Initial load + 20s visibility-aware polling
  useEffect(() => {
    void fetchSnapshot(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot(false);
        setRefreshSignal((s) => s + 1);
      }
    }, 20_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot(false);
        setRefreshSignal((s) => s + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [fetchSnapshot]);

  const openAuth = (mode: "login" | "register" | "claim-admin" = "login") => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleDataMutated = () => {
    void fetchSnapshot(false);
    setRefreshSignal((s) => s + 1);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strictly 3-zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              navigate({ page: "home" });
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 font-display"
          >
            AshesiSpace
          </a>

          {/* Zone 2: Concise single-line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400"
          >
            <a
              href="#/"
              onClick={(e) => {
                e.preventDefault();
                navigate({ page: "home" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                route.page === "home"
                  ? "text-slate-900 dark:text-slate-100 underline decoration-emerald-600 decoration-2 underline-offset-8"
                  : ""
              }`}
            >
              Overview
            </a>
            <a
              href="#/discover"
              onClick={(e) => {
                e.preventDefault();
                navigate({ page: "discover" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                route.page === "discover" || route.page === "room"
                  ? "text-slate-900 dark:text-slate-100 underline decoration-emerald-600 decoration-2 underline-offset-8"
                  : ""
              }`}
            >
              Rooms
            </a>
            <a
              href="#/reservations"
              onClick={(e) => {
                e.preventDefault();
                navigate({ page: "reservations" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                route.page === "reservations"
                  ? "text-slate-900 dark:text-slate-100 underline decoration-emerald-600 decoration-2 underline-offset-8"
                  : ""
              }`}
            >
              Reservations
            </a>
            <a
              href="#/admin"
              onClick={(e) => {
                e.preventDefault();
                navigate({ page: "admin" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                route.page === "admin"
                  ? "text-slate-900 dark:text-slate-100 underline decoration-emerald-600 decoration-2 underline-offset-8"
                  : ""
              }`}
            >
              Admin
            </a>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  logout();
                  showToast("Signed out", "info");
                }}
                className="hidden md:inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <UserIcon
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
                <span className="max-w-[140px] truncate">{user.name}</span>
                <LogOut
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth("login")}
                className="hidden md:inline-flex items-center rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
              className="md:hidden rounded-lg p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900"
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-4 space-y-2">
            {(
              [
                ["Overview", { page: "home" }],
                ["Rooms", { page: "discover" }],
                ["Reservations", { page: "reservations" }],
                ["Admin", { page: "admin" }],
              ] as Array<[string, Route]>
            ).map(([label, target]) => (
              <button
                key={label}
                type="button"
                onClick={() => navigate(target)}
                className="block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900"
              >
                {label}
              </button>
            ))}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileNavOpen(false);
                    showToast("Signed out", "info");
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
                >
                  Sign out ({user.name})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    openAuth("login");
                  }}
                  className="rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold"
                >
                  Sign in
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium"
              >
                {theme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Workspace Synchronization & Utility Strip */}
      <div className="border-b border-slate-200/70 dark:border-slate-800/80 bg-white/60 dark:bg-slate-950/60">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-mono tabular-nums">
              {summary?.lastSyncedAt
                ? `Last synced ${formatTimeOnly(summary.lastSyncedAt)}`
                : "Syncing availability..."}
            </span>
            <button
              type="button"
              onClick={() => void fetchSnapshot(true)}
              disabled={syncing}
              className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
            >
              {theme === "dark" ? (
                <>
                  <Sun
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  <span>Light mode</span>
                </>
              ) : (
                <>
                  <Moon
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  <span>Dark mode</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8">
        {route.page === "home" && (
          <HomePage
            summary={summary}
            availableRooms={availableRooms}
            recentRooms={recentRooms}
            loading={loading}
            error={syncError}
            onRetry={() => void fetchSnapshot(true)}
            onNavigateDiscover={(opts) =>
              navigate({
                page: "discover",
                search: opts?.search,
                roomType: opts?.roomType,
              })
            }
            onSelectRoom={(roomId) => navigate({ page: "room", roomId })}
            onDataMutated={handleDataMutated}
          />
        )}

        {route.page === "discover" && (
          <DiscoverPage
            buildings={buildings}
            initialSearch={route.search}
            initialRoomType={route.roomType}
            initialStatus={route.status}
            refreshSignal={refreshSignal}
            onSelectRoom={(roomId) => navigate({ page: "room", roomId })}
          />
        )}

        {route.page === "room" && (
          <RoomDetailsPage
            roomId={route.roomId}
            refreshSignal={refreshSignal}
            onBack={() => navigate({ page: "discover" })}
            onOpenAuth={() => openAuth("login")}
            onDataMutated={handleDataMutated}
          />
        )}

        {route.page === "reservations" && (
          <ReservationsPage
            refreshSignal={refreshSignal}
            onOpenAuth={() => openAuth("login")}
            onSelectRoom={(roomId) => navigate({ page: "room", roomId })}
            onDataMutated={handleDataMutated}
          />
        )}

        {route.page === "admin" && (
          <AdminPage
            refreshSignal={refreshSignal}
            onOpenAuth={(mode) => openAuth(mode || "login")}
            onSelectRoom={(roomId) => navigate({ page: "room", roomId })}
            onDataMutated={handleDataMutated}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>AshesiSpace · Find your space. Focus on your work.</div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="/api/export-zip"
              download="ashesispace-source.zip"
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400"
            >
              <Download
                className="h-3.5 w-3.5"
                aria-hidden="true"
              />
              <span>Download source ZIP</span>
            </a>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleDataMutated}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CampusSpaceShell />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
