"use client";

import { useEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";

interface InfiniteScrollTriggerProps {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void | Promise<void>;
  label: string;
  loadingLabel: string;
}

export function InfiniteScrollTrigger({
  hasMore,
  loading,
  onLoadMore,
  label,
  loadingLabel,
}: InfiniteScrollTriggerProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void onLoadMore();
        }
      },
      { rootMargin: "240px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, onLoadMore]);

  if (!hasMore) return null;

  return (
    <div className="history-load-more" ref={sentinelRef}>
      <button
        className="secondary-button compact-action"
        type="button"
        disabled={loading}
        onClick={() => void onLoadMore()}
      >
        {loading && <LoaderCircle size={15} className="spin" />}
        <span>{loading ? loadingLabel : label}</span>
      </button>
    </div>
  );
}
