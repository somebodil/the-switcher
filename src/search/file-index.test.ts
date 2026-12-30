import assert from "node:assert/strict";
import { describe as suite, it } from "node:test";
import { describe, FileIndex, type FileInfo, KeptIndex } from "./file-index.ts";
import { parseQuery } from "./query.ts";

function file(path: string, options: Partial<FileInfo> = {}): FileInfo {
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  return {
    path,
    basename: name.slice(0, dot),
    extension: name.slice(dot + 1),
    folder: slash === -1 ? "/" : path.slice(0, slash),
    mtime: 0,
    aliases: [],
    ...options,
  };
}

const vault = [
  file("Notes/Alpha Beta.md"),
  file("Notes/alphabet soup.md"),
  file("Notes/with-alias.md", { aliases: ["Zeta", "alpha alias"] }),
  file("Notes/Albums/song.md"),
  file("Archive/alpha-old.md"),
  file("Projects/Deep/Alpha plan.md"),
  file("img/alpha.png"),
  file("root-note.md"),
];

/** Paths that a query finds, in the order of the results. */
function find(query: string, files = vault, recentPaths: string[] = []): string[] {
  return new FileIndex(files, recentPaths)
    .search(parseQuery(query))
    .map((hit) => hit.entry.file.path);
}

suite("FileIndex.search: which files match", () => {
  const cases: [query: string, expected: string[]][] = [
    // a word in the name, in an alias or in the folder path
    ["soup", ["Notes/alphabet soup.md"]],
    ["zeta", ["Notes/with-alias.md"]],
    ["deep", ["Projects/Deep/Alpha plan.md"]],
    ["png", ["img/alpha.png"]],
    // the extension is part of the name, that of a note too
    ["alpha-old.md", ["Archive/alpha-old.md"]],
    ["notes/song.md", ["Notes/Albums/song.md"]],
    ["soup .md", ["Notes/alphabet soup.md"]],
    ["zeta md", ["Notes/with-alias.md"]],
    ["alpha.pn", ["img/alpha.png"]],
    ["alpha -md", ["img/alpha.png"]],
    ["alpha.txt", []],
    // case and spaces do not matter
    ["ALPHABETA", ["Notes/Alpha Beta.md"]],
    ['"alpha beta"', ["Notes/Alpha Beta.md"]],
    // every word has to match, in any order
    ["be alpha", ["Notes/Alpha Beta.md", "Notes/alphabet soup.md"]],
    ["beta alpha", ["Notes/Alpha Beta.md"]],
    ["alpha nothing", []],
    // a word with a dash removes what it matches
    ["plan -deep", []],
    ["old -zzz", ["Archive/alpha-old.md"]],
    ["al -notes -archive", ["img/alpha.png", "Projects/Deep/Alpha plan.md"]],
    // folders before the last slash, a part of the name after it
    ["Notes/", ["Notes/Alpha Beta.md", "Notes/alphabet soup.md", "Notes/Albums/song.md", "Notes/with-alias.md"]],
    ["Notes/alphab", ["Notes/Alpha Beta.md", "Notes/alphabet soup.md"]],
    ["Notes/zeta", ["Notes/with-alias.md"]],
    ["Archive/alphab", []],
    ["Projects/Deep", ["Projects/Deep/Alpha plan.md"]],
    ["Notes/Alb", ["Notes/Albums/song.md"]],
  ];
  for (const [query, expected] of cases) {
    it(`finds ${JSON.stringify(query)}`, () => {
      assert.deepEqual(find(query), expected);
    });
  }

  it("finds a Greek name in capitals and in small letters, while it is typed", () => {
    const greek = [file("Κόσμος.md"), file("ΟΔΟΣ.md")];
    for (const query of ["ΚΌΣ", "κόσ", "ΚΌΣΜΟΣ", "κόσμος"]) {
      assert.deepEqual(find(query, greek), ["Κόσμος.md"], query);
    }
    for (const query of ["οδοσ", "οδος", "ΟΔΟΣ"]) {
      assert.deepEqual(find(query, greek), ["ΟΔΟΣ.md"], query);
    }
  });

  it("lists every file for a query without a word", () => {
    assert.equal(find("").length, vault.length);
    assert.deepEqual(find(" - "), find(""));
    assert.deepEqual(find("/"), find(""));
  });
});

suite("FileIndex.search: order", () => {
  it("is alphabetical without a query, ignoring case and emoji", () => {
    assert.deepEqual(
      find("", [file("b/Cherry.md"), file("a/📝banana.md"), file("c/apple.md")]),
      ["c/apple.md", "a/📝banana.md", "b/Cherry.md"],
    );
  });

  it("does not sort by the space between an emoji and the name", () => {
    assert.deepEqual(
      find("", [file("n/📝 Memo.md"), file("n/2025 note.md"), file("n/Zebra.md")]),
      ["n/2025 note.md", "n/📝 Memo.md", "n/Zebra.md"],
    );
  });

  it("breaks ties by Markdown, then recently opened, then recently modified", () => {
    const files = [
      file("a/note.png", { mtime: 9 }),
      file("b/note.md", { mtime: 1 }),
      file("c/note.md", { mtime: 2 }),
      file("d/note.md", { mtime: 3 }),
      file("e/note.md", { mtime: 4 }),
    ];
    assert.deepEqual(find("", files, ["x.md", "c/note.md", "b/note.md"]), [
      "c/note.md",
      "b/note.md",
      "e/note.md",
      "d/note.md",
      "a/note.png",
    ]);
  });

  it("puts names and aliases that start with more of the words first", () => {
    const files = [
      file("n/zz alpha beta.md"),
      file("n/beta alpha.md"),
      file("n/alpha beta.md"),
      file("n/other.md", { aliases: ["Alpha", "Beta"] }),
    ];
    assert.deepEqual(find("al be", files), [
      "n/other.md",
      "n/alpha beta.md",
      "n/beta alpha.md",
      "n/zz alpha beta.md",
    ]);
  });

  it("counts a word once however often it is typed", () => {
    const files = [file("n/alpha.md"), file("n/beta alpha.md", { aliases: ["Beta"] })];
    assert.deepEqual(find("al al", files), ["n/alpha.md", "n/beta alpha.md"]);
  });

  it("looks past emoji to see what a name starts with", () => {
    assert.deepEqual(find("me", [file("n/a memo.md"), file("n/📝memo.md")]), [
      "n/📝memo.md",
      "n/a memo.md",
    ]);
  });

  it("lists a file under an alias if the first word finds the alias but not the name", () => {
    const files = [
      file("n/alpha.md"),
      file("n/alpha beta.md"),
      file("n/zzz.md", { aliases: ["Xyz", "The alpha", "alpha alias"] }),
      file("n/with-al.md", { aliases: ["alpha a"] }),
    ];
    assert.deepEqual(find("alpha", files), [
      "n/alpha.md",
      // listed under "alpha a"
      "n/with-al.md",
      // listed under "alpha alias", which starts with the word, not under the shorter "The alpha"
      "n/zzz.md",
      "n/alpha beta.md",
    ]);
  });
});

suite("FileIndex.search: a word that only the extension has", () => {
  it("puts the files that have the word elsewhere first", () => {
    const files = [
      file("n/a.md"),
      file("n/b.md", { aliases: ["the cmd"] }),
      file("n/cmd tools.md"),
      file("n/mdadm.md"),
      file("cmd/z.md"),
    ];
    assert.deepEqual(find("md", files), ["n/mdadm.md", "n/cmd tools.md", "n/b.md", "cmd/z.md", "n/a.md"]);
  });
});

suite("FileIndex.exclude", () => {
  it("hides the given paths until it is given others", () => {
    const index = new FileIndex(vault);
    const paths = () => index.search(parseQuery("al")).map((hit) => hit.entry.file.path);

    index.exclude(new Set(vault.map(({ path }) => path).filter((path) => /^Notes\/|\.png$/.test(path))));
    assert.deepEqual(paths(), ["Projects/Deep/Alpha plan.md", "Archive/alpha-old.md"]);
    assert.equal(index.search([]).length, 3);

    index.exclude(new Set());
    assert.equal(paths().length, 7);
  });
});

suite("describe", () => {
  const view = (query: string, info: FileInfo) => {
    const terms = parseQuery(query);
    const [hit] = new FileIndex([info]).search(terms);
    assert.ok(hit, `${query} should find ${info.path}`);
    return describe(hit, terms);
  };

  it("highlights every word in the name", () => {
    assert.deepEqual(view("be al", file("Notes/Alpha Beta.md")), {
      name: [
        { text: "Al", highlighted: true },
        { text: "pha ", highlighted: false },
        { text: "Be", highlighted: true },
        { text: "ta", highlighted: false },
      ],
      extension: null,
      folder: { outer: [], inner: [{ text: "Notes", highlighted: false }] },
      aliases: [],
    });
  });

  it("shows the extension of a file that is not Markdown, without highlighting it", () => {
    assert.deepEqual(view("c.pn", file("img/pic.png")), {
      name: [
        { text: "pi", highlighted: false },
        { text: "c", highlighted: true },
      ],
      extension: "png",
      folder: { outer: [], inner: [{ text: "img", highlighted: false }] },
      aliases: [],
    });
  });

  it("shows the aliases that a word matches", () => {
    assert.deepEqual(
      view("eta", file("Notes/with-alias.md", { aliases: ["Zeta", "Other", "Eta"] })),
      {
        name: [{ text: "with-alias", highlighted: false }],
        extension: null,
        folder: { outer: [], inner: [{ text: "Notes", highlighted: false }] },
        aliases: [
          [
            { text: "Z", highlighted: false },
            { text: "eta", highlighted: true },
          ],
          [{ text: "Eta", highlighted: true }],
        ],
      },
    );
  });

  it("highlights the part after the last slash and gives the path of the folder in two parts", () => {
    const shown = view("Deep/pl -zzz", file("Projects/Deep/Alpha plan.md"));
    assert.deepEqual(shown.name, [
      { text: "Alpha ", highlighted: false },
      { text: "pl", highlighted: true },
      { text: "an", highlighted: false },
    ]);
    assert.deepEqual(shown.folder, {
      outer: [{ text: "Projects", highlighted: false }],
      inner: [
        { text: "/", highlighted: false },
        { text: "Deep", highlighted: true },
      ],
    });
    assert.deepEqual(view("x", file("A/B C/D/E/x.md")).folder, {
      outer: [{ text: "A/B C/D", highlighted: false }],
      inner: [{ text: "/E", highlighted: false }],
    });
  });

  it("highlights what a word finds in the path of the folder", () => {
    assert.deepEqual(view("soft", file("61_Software/Notes/a.md")).folder, {
      outer: [
        { text: "61_", highlighted: false },
        { text: "Soft", highlighted: true },
        { text: "ware", highlighted: false },
      ],
      inner: [{ text: "/Notes", highlighted: false }],
    });
  });

  it("highlights a word in the name and in the folder if both have it", () => {
    const shown = view("no", file("Notes/note.md"));
    assert.deepEqual(shown.name, [
      { text: "no", highlighted: true },
      { text: "te", highlighted: false },
    ]);
    assert.deepEqual(shown.folder.inner, [
      { text: "No", highlighted: true },
      { text: "tes", highlighted: false },
    ]);
  });

  it("cuts a match that reaches from the outer folders into the innermost one", () => {
    assert.deepEqual(view("ware/no", file("Software/Notes/a.md")).folder, {
      outer: [
        { text: "Soft", highlighted: false },
        { text: "ware", highlighted: true },
      ],
      inner: [
        { text: "/No", highlighted: true },
        { text: "tes", highlighted: false },
      ],
    });
  });

  it("highlights the whole word where the path has it, and not its folders apart from that", () => {
    assert.deepEqual(view("a/b", file("Data/a/b/x.md")).folder, {
      outer: [
        { text: "Data/", highlighted: false },
        { text: "a", highlighted: true },
      ],
      inner: [{ text: "/b", highlighted: true }],
    });
  });

  it("finds a word in a folder with spaces in its name", () => {
    assert.deepEqual(view("bc", file("A/B C/x.md")).folder.inner, [
      { text: "/", highlighted: false },
      { text: "B C", highlighted: true },
    ]);
  });

  it("does not highlight what a word with a minus finds, or the name part of a word with a slash", () => {
    assert.deepEqual(view("x -notes/zzz", file("Notes/x.md")).folder.inner, [
      { text: "Notes", highlighted: false },
    ]);
    assert.deepEqual(view("Plans/no", file("Plans/Dno/now.md")).folder, {
      outer: [{ text: "Plans", highlighted: true }],
      inner: [{ text: "/Dno", highlighted: false }],
    });
  });

  it("has no folder for a file in the root of the vault", () => {
    assert.deepEqual(view("root", file("root-note.md")).folder, { outer: [], inner: [] });
  });
});

/** Numbers that are the same in every run, so that a test that fails can be looked at again. */
function numbers(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) >>> 0;
    return x / 2 ** 32;
  };
}

/** A vault of files whose names share words, some with emoji, aliases, and folders in folders. */
function manyFiles(count: number, random: () => number): FileInfo[] {
  const words = ["note", "Plan", "meeting", "회의", "노트 정리", "📝 memo", "alpha", "Alpha Beta", "al", "plan b", "🇰🇷 여행", "x"];
  const word = (): string => words[Math.floor(random() * words.length)];
  return Array.from({ length: count }, (_, i) => {
    const folder = random() < 0.1 ? "" : `${word()}/${word()} ${i % 5}`;
    const extension = random() < 0.8 ? "md" : "png";
    return file(`${folder === "" ? "" : `${folder}/`}${word()} ${word()} ${i % 40}.${extension}`, {
      mtime: Math.floor(random() * 1000),
      aliases: random() < 0.3 ? [`${word()} ${i % 9}`, word()] : [],
    });
  });
}

/** What a search gives, in a form that two searches can be compared by. */
function listed(index: FileIndex, query: string): string[] {
  return index.search(parseQuery(query)).map((hit) => `${hit.entry.file.path} ${hit.prefixCount} ${hit.sortText}`);
}

suite("FileIndex: what it keeps from one search and from one index to the next", () => {
  it("finds the same while a query is typed, changed and taken back as an index that never searched before", () => {
    const random = numbers(7);
    const files = manyFiles(600, random);
    const typed = [
      "note plan 3", "회의 정리", "al", "alpha/ no", "plan/note", "plan -note", "-al -x me", "📝", "memo 1", "노트정리/", "x x", "\"plan b\" 2",
    ];
    const index = new FileIndex(files, [files[3].path, files[90].path]);
    for (const query of typed) {
      // Key by key, then back again key by key, and then the whole query after another one
      const steps = [
        ...Array.from({ length: query.length }, (_, i) => query.slice(0, i + 1)),
        ...Array.from({ length: query.length }, (_, i) => query.slice(0, query.length - i - 1)),
        "zz",
        query,
      ];
      for (const step of steps) {
        const fresh = new FileIndex(files, [files[3].path, files[90].path]);
        assert.deepEqual(listed(index, step), listed(fresh, step), `after typing up to "${step}" of "${query}"`);
      }
    }
  });

  it("finds the same after the files that are excluded change", () => {
    const files = manyFiles(300, numbers(11));
    const index = new FileIndex(files);
    listed(index, "no");
    const plans = new Set(files.map(({ path }) => path).filter((path) => /plan/i.test(path)));
    index.exclude(plans);
    const fresh = new FileIndex(files);
    fresh.exclude(plans);
    assert.deepEqual(listed(index, "not"), listed(fresh, "not"));
    index.exclude(new Set());
    assert.deepEqual(listed(index, "note"), listed(new FileIndex(files), "note"));
  });

  it("is the same index with what was kept of the one before as without, whatever changed in between", () => {
    const random = numbers(23);
    let files = manyFiles(500, random);
    const kept = new KeptIndex();
    for (let round = 0; round < 12; round++) {
      const recent = [files[Math.floor(random() * files.length)].path, files[Math.floor(random() * files.length)].path];
      // The file that is open is not listed, and it is another one each time
      const open = files[Math.floor(random() * files.length)].path;
      const shown = files.filter((info) => info.path !== open);
      const withKept = new FileIndex(shown, recent, kept);
      const without = new FileIndex(shown, recent);
      for (const query of ["", "al", "note 1", "회의/ 노트", "-plan me"]) {
        assert.deepEqual(listed(withKept, query), listed(without, query), `round ${round}, "${query}"`);
      }
      // Between two times that a dialog opens: files go, come, get another name, time or alias
      files = files
        .filter(() => random() > 0.05)
        .map((info) => {
          const dice = random();
          if (dice < 0.05) {
            return file(info.path.replace(/(\d+)\./, (_, n: string) => `${Number(n) + 1}.`), { mtime: info.mtime, aliases: info.aliases });
          }
          if (dice < 0.1) {
            return { ...info, aliases: info.aliases.length > 0 ? [] : ["Alpha again"] };
          }
          if (dice < 0.2) {
            return { ...info, mtime: info.mtime + 5 };
          }
          // As Obsidian does it: what is told of a file is made anew each time
          return { ...info, aliases: [...info.aliases] };
        })
        .concat(manyFiles(20, random).map((info) => ({ ...info, path: `new ${round}/${info.path}`, folder: `new ${round}/${info.folder}` })));
      // Two files of one path cannot be: the later one counts
      files = [...new Map(files.map((info) => [info.path, info])).values()];
    }
    assert.ok(kept.hits.size <= files.length + 256 + 60, "what is kept of files that are gone does not pile up");
  });
});
