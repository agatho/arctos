"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useSession } from "next-auth/react";
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Loader2,
  UserCheck,
  UserX,
  RefreshCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";
import { fetchAllPages } from "@/lib/api-client";

interface UserRole {
  userId: string;
  userName: string;
  userEmail: string;
  role: string;
  lineOfDefense: string;
  department: string | null;
  lastLogin: string | null;
  isActive: boolean;
}

export default function AccessReviewsPage() {
  const t = useTranslations("accessReview");
  const tLod = useTranslations("lod");
  const label = useEnumLabel();
  const { data: _session } = useSession();
  const { formatDate } = useDateFormat();
  const [_reviewing, _setReviewing] = useState<Set<string>>(new Set());
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [revoked, setRevoked] = useState<Set<string>>(new Set());

  // [ARCTOS-FULL-2026-08-31 · OP-050] Previously `limit=200` + `if (res.ok)`
  // without else. The server rejects `limit > 100` with 422 (#NIGHT-059), so
  // every tenant saw an empty access review here — and an empty
  // access review reads like the result "no permissions to
  // review", not like an error. Now paginated and the error named.
  //
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). An error is logged as before
  // and ends up in the query's error state.
  const {
    data: users = [],
    isPending: loading,
    isError: loadError,
    refetch,
  } = useQuery<UserRole[]>({
    queryKey: ["access-reviews", "users"],
    queryFn: async () => {
      // [ARCTOS-FULL-2026-08-31 / WP12 · S14-19] `(u: any)` — typed to the
      // fields this mapper actually reads.
      type UserRow = {
        id: string;
        name?: string | null;
        email?: string | null;
        roles?: Array<{
          role?: string;
          lineOfDefense?: string | null;
          department?: string | null;
        }>;
        lastLoginAt?: string | null;
        isActive?: boolean;
      };
      try {
        const rows = await fetchAllPages<UserRow>("/api/v1/users");
        return rows.map((u) => ({
          userId: u.id,
          userName: u.name ?? "Unknown",
          userEmail: u.email ?? "",
          role: u.roles?.[0]?.role ?? "viewer",
          lineOfDefense: u.roles?.[0]?.lineOfDefense ?? "-",
          department: u.roles?.[0]?.department ?? null,
          lastLogin: u.lastLoginAt ?? null,
          isActive: u.isActive ?? true,
        }));
      } catch (err) {
        console.error("access-reviews: user list not loaded", err);
        throw err;
      }
    },
  });

  const fetchUsers = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleApprove = (userId: string) => {
    setApproved((prev) => new Set([...prev, userId]));
    setRevoked((prev) => {
      const n = new Set(prev);
      n.delete(userId);
      return n;
    });
  };

  const handleRevoke = (userId: string) => {
    setRevoked((prev) => new Set([...prev, userId]));
    setApproved((prev) => {
      const n = new Set(prev);
      n.delete(userId);
      return n;
    });
  };

  const totalReviewed = approved.size + revoked.size;
  const totalUsers = users.length;
  const progress =
    totalUsers > 0 ? Math.round((totalReviewed / totalUsers) * 100) : 0;

  const roleColors: Record<string, string> = {
    admin: "bg-red-100 text-red-900 border-red-300",
    risk_manager: "bg-orange-100 text-orange-900 border-orange-300",
    auditor: "bg-purple-100 text-purple-900 border-purple-300",
    control_owner: "bg-blue-100 text-blue-900 border-blue-300",
    dpo: "bg-indigo-100 text-indigo-900 border-indigo-300",
    process_owner: "bg-teal-100 text-teal-900 border-teal-300",
    viewer: "bg-gray-100 text-gray-900 border-gray-300",
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* [ARCTOS-FULL-2026-08-31 · OP-050] A load error must not pass here as
          "no permissions to review". */}
      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertTriangle size={16} />
          {t("loadError")}
        </div>
      )}
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchUsers}>
          <RefreshCcw size={14} className="mr-1.5" />
          {t("refresh")}
        </Button>
      </div>

      {/* Progress Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Users size={20} className="text-blue-600" />
              <div>
                <p className="text-2xl font-bold text-gray-900">{totalUsers}</p>
                <p className="text-xs text-gray-500">{t("totalUsers")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={20} className="text-green-600" />
              <div>
                <p className="text-2xl font-bold text-gray-900">
                  {approved.size}
                </p>
                <p className="text-xs text-gray-500">{t("approvedCount")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <AlertTriangle size={20} className="text-red-600" />
              <div>
                <p className="text-2xl font-bold text-gray-900">
                  {revoked.size}
                </p>
                <p className="text-xs text-gray-500">{t("revokedCount")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Clock size={20} className="text-amber-600" />
              <div>
                <p className="text-2xl font-bold text-gray-900">{progress}%</p>
                <p className="text-xs text-gray-500">{t("progress")}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-gray-200 rounded-full h-2">
        <div
          className="bg-blue-600 h-2 rounded-full transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* User List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("listTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {users.map((user) => {
              const isApproved = approved.has(user.userId);
              const isRevoked = revoked.has(user.userId);
              const isReviewed = isApproved || isRevoked;

              return (
                <div
                  key={user.userId}
                  className={`flex items-center gap-4 rounded-lg border px-4 py-3 transition-colors ${
                    isRevoked
                      ? "border-red-200 bg-red-50/50"
                      : isApproved
                        ? "border-green-200 bg-green-50/50"
                        : "border-gray-200 bg-white hover:bg-gray-50"
                  }`}
                >
                  {/* User Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-gray-900 truncate">
                        {user.userName}
                      </p>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${roleColors[user.role] ?? ""}`}
                      >
                        {label("role", user.role)}
                      </Badge>
                      {user.lineOfDefense !== "-" && (
                        <Badge variant="outline" className="text-[10px]">
                          {enumLabel(tLod, "", user.lineOfDefense)}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {user.userEmail}
                    </p>
                    {user.department && (
                      <p className="text-xs text-gray-400 mt-0.5">
                        {t("department", { name: user.department })}
                      </p>
                    )}
                  </div>

                  {/* Last Login */}
                  <div className="text-right shrink-0">
                    {user.lastLogin ? (
                      <p className="text-xs text-gray-500">
                        {t("lastLogin", {
                          date: formatDate(user.lastLogin),
                        })}
                      </p>
                    ) : (
                      <p className="text-xs text-red-500">
                        {t("neverLoggedIn")}
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isReviewed ? (
                      <Badge
                        variant="outline"
                        className={
                          isApproved
                            ? "bg-green-100 text-green-900 border-green-300"
                            : "bg-red-100 text-red-900 border-red-300"
                        }
                      >
                        {isApproved ? t("badgeApproved") : t("badgeRevoked")}
                      </Badge>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleApprove(user.userId)}
                          className="text-green-700 hover:bg-green-50 border-green-300"
                        >
                          <UserCheck size={14} className="mr-1" />
                          {t("approve")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRevoke(user.userId)}
                          className="text-red-700 hover:bg-red-50 border-red-300"
                        >
                          <UserX size={14} className="mr-1" />
                          {t("revoke")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
