"use client";

// [OP-520] The academy dashboard linked "Courses" and the "Active courses"
// tile to /academy/courses, which had no page. This is the course list on
// GET /api/v1/academy/courses (search and course-type filter, paginated),
// each course linking to its detail page; admins can create a course
// (POST admits admin only).

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { BookOpen, Clock, Loader2, Plus, RefreshCcw } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ErrorRetry } from "@/components/ui/error-retry";
import { CourseCreateDialog } from "@/components/academy/course-create-dialog";
import { createAcademyCourseSchema } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// [OP-520] POST /academy/courses is `withAuth("admin")`.
const COURSE_CREATE_ROLES = ["admin"] as const;

const COURSE_TYPES = createAcademyCourseSchema.shape.courseType.options;
const PAGE_SIZE = 50;

interface Course {
  id: string;
  courseType: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  passingScorePct: number;
  isMandatory: boolean;
  isActive: boolean;
  language: string;
}

interface CoursePage {
  data: Course[];
  pagination: { page: number; total: number; totalPages: number };
}

export default function AcademyCoursesPage() {
  return (
    <ModuleGate moduleKey="academy">
      <CourseList />
    </ModuleGate>
  );
}

function CourseList() {
  const t = useTranslations("academy");
  const apiErrorMessage = useApiErrorMessage();
  const canCreate = useHasOrgRole(COURSE_CREATE_ROLES);
  const [search, setSearch] = useState("");
  const [courseType, setCourseType] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, error, isPending, isFetching, refetch } = useQuery<CoursePage>({
    queryKey: ["academy", "courses", { search, courseType, page }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (search.trim()) params.set("search", search.trim());
      if (courseType) params.set("courseType", courseType);
      const res = await fetch(`/api/v1/academy/courses?${params}`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      return (await res.json()) as CoursePage;
    },
  });

  const courses = data?.data ?? [];
  const totalPages = data?.pagination.totalPages ?? 1;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("courses.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("courses.description")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label={t("courses.refresh")}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          {canCreate && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} className="mr-1" />
              {t("courses.create")}
            </Button>
          )}
        </div>
      </div>

      <CourseCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async () => {
          await refetch();
        }}
      />

      <div className="flex flex-wrap gap-3">
        <Input
          className="max-w-xs"
          value={search}
          maxLength={200}
          placeholder={t("courses.searchPlaceholder")}
          aria-label={t("courses.searchPlaceholder")}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
          value={courseType}
          aria-label={t("courses.typeFilter")}
          onChange={(e) => {
            setCourseType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("courses.allTypes")}</option>
          {COURSE_TYPES.map((c) => (
            <option key={c} value={c}>
              {enumLabel(t, "courseTypes", c)}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <ErrorRetry
          className=""
          title={t("courses.loadFailed")}
          message={apiErrorMessage(error, t("courses.loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : isPending ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : courses.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          {t("courses.empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {courses.map((c) => (
            <Link
              key={c.id}
              href={`/academy/courses/${c.id}`}
              className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 bg-white p-4 hover:shadow-sm transition-shadow"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <BookOpen size={14} className="shrink-0 text-gray-400" />
                  <span className="truncate text-sm font-medium text-gray-900">
                    {c.title}
                  </span>
                </div>
                {c.description && (
                  <p className="mt-1 line-clamp-1 text-xs text-gray-500">
                    {c.description}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {enumLabel(t, "courseTypes", c.courseType)}
                  </Badge>
                  {c.isMandatory && (
                    <Badge className="bg-red-100 text-red-800">
                      {t("mandatory")}
                    </Badge>
                  )}
                  {!c.isActive && (
                    <Badge variant="secondary">{t("courses.inactive")}</Badge>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-right text-xs text-gray-500">
                <p className="flex items-center justify-end gap-1">
                  <Clock size={12} />
                  {t("courses.minutes", { count: c.durationMinutes })}
                </p>
                <p className="mt-1">
                  {t("passingScore")}: {c.passingScorePct}%
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}

      {!error && totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || isFetching}
            onClick={() => setPage((p) => p - 1)}
          >
            {t("courses.previous")}
          </Button>
          <span className="text-gray-500">
            {t("courses.pageOf", { page, totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || isFetching}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("courses.next")}
          </Button>
        </div>
      )}
    </div>
  );
}
