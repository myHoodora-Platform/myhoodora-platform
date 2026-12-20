import type { NewsEmails } from "@myhoodora/api-contract/news-emails";
import { errorMessage } from "@myhoodora/api-contract/errors";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/core/api/client";
import { useSignedInUser } from "@/core/auth/auth-provider";
import { useToast } from "@/shared/ui/toast";

/** News and greetings by email (contract §52): off until someone says yes. */
export function useNewsEmails(via: "settings" | "ask_card") {
  const user = useSignedInUser();
  const client = useQueryClient();
  const toast = useToast();
  const key = ["news-emails", user.uid] as const;
  const state = useQuery({ queryKey: key, queryFn: () => apiFetch<NewsEmails>(user, "/news-emails/me"), staleTime: 60 * 60 * 1000 });
  const set = useMutation({
    mutationFn: (on: boolean) => apiFetch<NewsEmails>(user, "/news-emails/me", { method: "PUT", json: { on, via } }),
    onSuccess: (next) => client.setQueryData(key, next),
    onError: (err) => toast(errorMessage(err)),
  });
  return { state: state.data, saving: set.isPending, set: set.mutate };
}
