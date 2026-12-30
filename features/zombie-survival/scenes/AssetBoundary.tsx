"use client";

import { Component } from "react";
import type { ReactNode } from "react";

// If a 3D model cannot be loaded (missing file, blocked request, unsupported format) the fallback is shown instead of
// the whole game crashing. Used around every model-based view; each has a simple built-in stand-in.
export default class AssetBoundary extends Component<{ children: ReactNode; fallback: ReactNode; label: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`[zombie-arena] ${this.props.label} failed to load; using the built-in version.`, error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
