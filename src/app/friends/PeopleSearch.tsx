"use client";

import { Impression } from "@/app/_components/Impression";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { profilePath } from "@/lib/friends/links";
import { searchPeopleAction } from "@/lib/friends/request-actions";
import type { PersonResult } from "@/lib/friends/requests";
import { SocialIcon } from "../_components/SocialIcon";
import { PersonRow } from "./Person";
import { RequestButtons } from "./RequestButtons";

export function PeopleSearch({
  accountId,
  children,
}: {
  accountId: string;
  children: React.ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const query = value.trim();

  return (
    <>
      <div
        role="search"
        className="flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface) px-4 text-(--muted) focus-within:border-(--accent-soft)"
      >
        <SocialIcon name="search" size={20} />
        <input
          ref={field}
          type="search"
          aria-label="Search people by name"
          placeholder="Search people by name"
          value={value}
          maxLength={64}
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
          className="min-w-0 flex-1 py-3 text-base text-foreground outline-none placeholder:text-(--muted) [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setValue("");
              field.current?.focus();
            }}
            className="-mr-2 rounded-full p-2 hover:bg-(--surface-2) hover:text-foreground"
          >
            <SocialIcon name="close" />
          </button>
        )}
      </div>
      {!query ? (
        children
      ) : query.length < 2 ? (
        <p role="status" className="text-sm text-neutral-400">
          Enter at least two characters.
        </p>
      ) : (
        // Key each search so a late response can never replace the current results.
        <Results key={query} accountId={accountId} query={query} />
      )}
    </>
  );
}

function Results({
  accountId,
  query,
}: {
  accountId: string;
  query: string;
}) {
  const [results, setResults] = useState<PersonResult[] | "error" | "signed-out">();
  const search = useCallback(async () => {
    try {
      setResults((await searchPeopleAction(accountId, query)) ?? "signed-out");
    } catch {
      setResults("error");
    }
  }, [accountId, query]);

  useEffect(() => {
    const timer = setTimeout(search, 250);
    return () => clearTimeout(timer);
  }, [search]);

  if (results === "error" || results === "signed-out") {
    return (
      <p role="alert" className="text-sm text-(--accent-soft)">
        {results === "error" && <Impression name="search_failed" source="friends" />}
        {results === "signed-out" ? (
          "Your account changed. Refresh to continue."
        ) : (
          <>
            Couldn’t search right now.{" "}
            <button
              type="button"
              className="font-medium underline underline-offset-2"
              onClick={() => {
                setResults(undefined);
                void search();
              }}
            >
              Try again
            </button>
          </>
        )}
      </p>
    );
  }
  if (!results?.length) {
    return (
      <p role="status" className="text-sm text-neutral-400">
        {results && <Impression name="search_failed" source="friends" />}
        {results ? "No matches. Try a different name." : "Searching…"}
      </p>
    );
  }

  return (
    <section aria-label="Search results">
      <p role="status" className="text-sm text-neutral-400">
        {results.length === 12
          ? "Showing the first 12 matches"
          : `${results.length} ${results.length === 1 ? "match" : "matches"}`}
      </p>
      <ul className="divide-y divide-(--border)">
        {results.map((person) => (
          <PersonRow key={person.token} person={person}>
            {person.friendId ? (
              <Link
                href={profilePath(person.friendId)}
                prefetch={false}
                aria-label={`View profile for ${person.name}`}
                className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-(--accent-soft) hover:underline"
              >
                View profile <SocialIcon name="arrow" size={16} />
              </Link>
            ) : (
              <RequestButtons
                accountId={accountId}
                name={person.name}
                target={{ token: person.token }}
                requestId={person.requestId}
                status={person.status}
                refreshResultsAction={search}
              />
            )}
          </PersonRow>
        ))}
      </ul>
    </section>
  );
}
