"use client";

import { CssBaseline, ThemeProvider } from "@mui/material";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { buildSiteColorVars, buildSiteFontVars, createSiteTheme } from "../theme";
import { getSiteCustomFontFace, normalizeSiteSettings } from "../lib/siteSettings";

const SiteSettingsContext = createContext(normalizeSiteSettings());

export function useSiteSettings() {
  return useContext(SiteSettingsContext);
}

export default function SiteThemeProvider({ children, siteSettings }) {
  const [currentSettings, setCurrentSettings] = useState(() => normalizeSiteSettings(siteSettings));
  const lastPublishedSettings = useRef(siteSettings);
  const theme = useMemo(() => createSiteTheme(currentSettings), [currentSettings]);
  const customFontFace = useMemo(() => getSiteCustomFontFace(currentSettings), [currentSettings]);
  const siteVars = useMemo(() => ({
    ...buildSiteColorVars(currentSettings),
    ...buildSiteFontVars(currentSettings),
  }), [currentSettings]);

  useEffect(() => {
    if (lastPublishedSettings.current === siteSettings) return;
    const nextSettings = normalizeSiteSettings(siteSettings);
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      lastPublishedSettings.current = siteSettings;
      setCurrentSettings((previous) =>
        JSON.stringify(previous) === JSON.stringify(nextSettings) ? previous : nextSettings
      );
    });
    return () => { active = false; };
  }, [siteSettings]);

  useEffect(() => {
    const applySettings = (value) => setCurrentSettings((previous) => {
      const nextSettings = normalizeSiteSettings({ ...previous, ...value });
      return JSON.stringify(previous) === JSON.stringify(nextSettings) ? previous : nextSettings;
    });
    const handleSettingsUpdated = (event) => applySettings(event.detail || {});

    window.addEventListener("site-settings-updated", handleSettingsUpdated);
    return () => window.removeEventListener("site-settings-updated", handleSettingsUpdated);
  }, []);

  useEffect(() => {
    Object.entries(siteVars).forEach(([name, value]) => {
      if (document.body.style.getPropertyValue(name) !== value) document.body.style.setProperty(name, value);
    });
  }, [siteVars]);

  useEffect(() => {
    let style = document.head.querySelector("style[data-site-custom-font]");
    if (!customFontFace) {
      style?.remove();
      return undefined;
    }
    if (!style) {
      style = document.createElement("style");
      style.setAttribute("data-site-custom-font", "true");
      document.head.appendChild(style);
    }
    if (style.textContent !== customFontFace) style.textContent = customFontFace;
    return undefined;
  }, [customFontFace]);

  return (
    <SiteSettingsContext.Provider value={currentSettings}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </SiteSettingsContext.Provider>
  );
}
