"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

interface PaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
}

export function PaginationBar({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
}: PaginationBarProps) {
  const { language } = useLanguage();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  if (totalItems === 0) return null;

  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pageNumbers = buildPageList(safePage, totalPages);

  return (
    <nav
      className="pagination-bar"
      aria-label={language === "pt" ? "Paginação" : "Pagination"}
    >
      <div className="pagination-summary">
        <span>
          {language === "pt"
            ? `Exibindo ${start}–${end} de ${totalItems}`
            : `Showing ${start}–${end} of ${totalItems}`}
        </span>
        {onPageSizeChange && (
          <label className="pagination-size-select">
            <span>{language === "pt" ? "Por página:" : "Per page:"}</span>
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="pagination-controls">
          <button
            className="pagination-btn"
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label={language === "pt" ? "Página anterior" : "Previous page"}
          >
            <ChevronLeft size={16} />
          </button>

          {pageNumbers.map((item, idx) =>
            item === "ellipsis" ? (
              <span className="pagination-ellipsis" key={`e-${idx}`}>
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={item === safePage ? "pagination-btn active" : "pagination-btn"}
                aria-current={item === safePage ? "page" : undefined}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            ),
          )}

          <button
            className="pagination-btn"
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label={language === "pt" ? "Próxima página" : "Next page"}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </nav>
  );
}

function buildPageList(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let i = left; i <= right; i += 1) pages.push(i);
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}
