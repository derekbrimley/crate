import React from "react";
import { NavLink, useLocation } from "react-router-dom";

const icon = (children: React.ReactNode) => (
  <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>{children}</svg>
);

const NAV_ITEMS = [
  {
    to: "/",
    label: "CRATES",
    icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M3 7h18l-1.5 12.5a1 1 0 01-1 .5H5.5a1 1 0 01-1-.5L3 7zM3 7l2-3h14l2 3M9 11v5M15 11v5" />),
  },
  {
    to: "/discover",
    label: "DISCOVER",
    icon: icon(<><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" strokeLinejoin="round" d="M15.5 8.5l-2 5-5 2 2-5 5-2z" /></>),
  },
  {
    to: "/search",
    label: "SEARCH",
    icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />),
  },
  {
    to: "/library",
    label: "LIBRARY",
    icon: icon(<path strokeLinecap="round" strokeLinejoin="round" d="M3 6h2v14H3V6zm4 0h2v14H7V6zm4 0h2v14h-2V6zm4-2h2v16h-2V4zm4 1h2v14h-2V5z" />),
  },
];

// Crates stays lit on a crate's own page; the profile-menu pages (History,
// Import) light nothing.
function isNavActive(to: string, pathname: string): boolean {
  if (to === "/") return pathname === "/" || pathname.startsWith("/crates");
  return pathname.startsWith(to);
}

export function BottomNav() {
  const { pathname } = useLocation();
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-crate-border"
      style={{
        background: "rgb(var(--c-surface) / calc(0.97 * var(--tint)))",
        backdropFilter: "blur(16px)",
        boxShadow: "0 -4px 24px rgba(0,0,0,0.6)",
        paddingBottom: "var(--safe-b)",
      }}
    >
      <div className="flex max-w-xl md:max-w-3xl lg:max-w-6xl mx-auto" style={{ height: "var(--nav-h)" }}>
        {NAV_ITEMS.map(({ to, label, icon }) => (
          <NavLink key={to} to={to} className="flex-1 flex">
            {() => {
              const isActive = isNavActive(to, pathname);
              return (
                <span className="flex flex-col items-center justify-center gap-1 w-full transition-all duration-200">
                  <span
                    className="transition-all duration-200"
                    style={{
                      color: isActive ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))",
                      filter: isActive
                        ? "drop-shadow(0 0 6px rgb(var(--c-accent) / calc(0.7 * var(--tint)))) drop-shadow(0 0 12px rgb(var(--c-accent) / calc(0.4 * var(--tint))))"
                        : "none",
                    }}
                  >
                    {icon}
                  </span>
                  <span
                    className={`font-display text-[13px] sm:text-[15px] leading-none transition-all duration-200 ${isActive ? "nav-active-label" : ""}`}
                    style={{
                      color: isActive ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))",
                      letterSpacing: "0.14em",
                      textShadow: isActive ? "0 0 8px rgb(var(--c-accent) / calc(0.6 * var(--tint)))" : "none",
                    }}
                  >
                    {label}
                  </span>
                  <span
                    className={`rounded-full transition-all duration-300 ${isActive ? "nav-indicator" : ""}`}
                    style={{
                      width: 4,
                      height: 4,
                      background: isActive ? "rgb(var(--c-accent))" : "transparent",
                      boxShadow: isActive ? "0 0 6px rgb(var(--c-accent)), 0 0 12px rgb(var(--c-accent))" : "none",
                    }}
                  />
                </span>
              );
            }}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
