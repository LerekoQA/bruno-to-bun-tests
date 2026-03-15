import { describe, expect, test } from "bun:test";

import { verifySha512Crypt } from "../util/sha512Crypt";

describe("verifySha512Crypt", () => {
  test("should verify the Drepper spec test vector", () => {
    const hash = "$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1";
    expect(verifySha512Crypt("Hello world!", hash)).toBe(true);
  });

  test("should reject wrong password against spec test vector", () => {
    const hash = "$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1";
    expect(verifySha512Crypt("Wrong password", hash)).toBe(false);
  });

  test("should verify spec test vector with explicit rounds=5000", () => {
    const hash = "$6$rounds=5000$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1";
    expect(verifySha512Crypt("Hello world!", hash)).toBe(true);
  });

  test("should verify with rounds=10000 (passlib-verified vector)", () => {
    const hash = "$6$rounds=10000$saltstringsaltst$OW1/O6BYHV6BcXZu8QVeXbDWra3Oeqh0sbHbbMCVNSnCM/UrjmM0Dp8vOuZeHBy/YTBmSK6H9qs/y3RnOaw5v.";
    expect(verifySha512Crypt("Hello world!", hash)).toBe(true);
  });

  test("should verify with rounds=1400 and long password (passlib-verified vector)", () => {
    const hash = "$6$rounds=1400$anotherlongsalts$POfYwTEok97VWcjxIiSOjiykti.o/pQs.wPvMxQ6Fm7I6IoYN3CmLs66x9t0oSwbtEW7o7UmJEiDwGqd8p4ur1";
    expect(verifySha512Crypt("a very much longer text to encrypt.  This one even stretches over morethan one line.", hash)).toBe(true);
  });

  test("should verify with rounds=77777 and short salt (passlib-verified vector)", () => {
    const hash = "$6$rounds=77777$short$5NwGczlJztHv5yRBnXTSrudUP/05TaA6LL4.ukZ0i.NeRhu6xUTvzrXZYBDpekQPwAHaeJQk3HMm82KNxCjXo0";
    expect(verifySha512Crypt("we have a hierarchical decomposition", hash)).toBe(true);
  });

  test("should verify empty password (passlib-verified vector)", () => {
    const hash = "$6$testsalt$0OWqLpKLoP11mKvMse.8gES7VymgbQOIDL22wcmVJLorEm2JPu5Rs8thyjVTGqMZ/RAc.dhS67lfzBas1Y1AX/";
    expect(verifySha512Crypt("", hash)).toBe(true);
  });

  test("should return false for empty hash", () => {
    expect(verifySha512Crypt("password", "")).toBe(false);
  });

  test("should return false for non-sha512 hash", () => {
    expect(verifySha512Crypt("password", "$5$salt$hash")).toBe(false);
  });

  test("should return false for malformed sha512 hash (no encoded part)", () => {
    expect(verifySha512Crypt("password", "$6$salt")).toBe(false);
  });

  test("should return false for malformed sha512 hash (empty salt)", () => {
    expect(verifySha512Crypt("password", "$6$$encoded")).toBe(false);
  });

  test("should return false for malformed rounds value", () => {
    expect(verifySha512Crypt("password", "$6$rounds=abc$salt$encoded")).toBe(false);
  });
});

describe("verifySha512Crypt - passlib-generated hashes (rounds=5000)", () => {
  const vectors = [
    {
      password: "orange monkey bicycle",
      hash: "$6$q/.Raj7iDXp.s3hq$u1/8RcFjb0XFHyQOkd72J/lhKGTM1rVI/5moRpJPjUfPutHgWD8rcli07ABrc3KVjevls3D23Ck2TdSKd0Dak.",
    },
    {
      password: "quantum forest melody",
      hash: "$6$9pQczgU8DKp6AFiY$iPfMuEiwrQvYBW0glgeKh9C4M4kX7h61tDPeucWh6BKh.BgNFwM3b7tSJiEj4Lb5eixgoW5lpdxMZkaJRszLk/",
    },
    {
      password: "thunder crystal piano",
      hash: "$6$Boi5k7S8g8rrqxNw$4GpZo6bQ.OXnIdeIRtmHcU3de9J8LXa8gyQzKNm6gmzZ0RaQDChKbp.t/kmpaHRymTgkzxtFd61J/TXgAimSY.",
    },
    {
      password: "velvet dragon sunrise",
      hash: "$6$x0PjXdcXFhLjKODW$MoHX72E8hqWa5DAFRH3QhANDrgVdBC2oNwqoRwmM4yu..0rBXGg3UnQjWHtuUoljnNNNcYFKke0KmHC/HI5OT/",
    },
    {
      password: "cobalt whisper marble",
      hash: "$6$GKg6dKGzJhCjOd6j$1cHREAFCKPRP/ZB8ivNaI8494HSORnZgh39wrxlajb2vM3bCHAdQc7wqUylKQmHHuSnVf8aNvEOET605TN6oi0",
    },
    {
      password: "phantom river anchor",
      hash: "$6$njflHzxeH35Hqudm$qXniadMzWFbBo/W0NDWSRhsxowUQhPa2wXqRw43o4lXhnqdJRVMsS4Tm10LxN1ARHNHu/4FM6405ryyi2l2HR1",
    },
    {
      password: "neon glacier trumpet",
      hash: "$6$mVO2FxmwDeHPhX6V$8LnRJ5lTifcXKmNC/ooj1DZAfQs4HoZxm5ri2HbweCNTJU9iCjsTe8.50pqe1YgioY0RXF03TK2GyVEhv5wP./",
    },
    {
      password: "silver compass riddle",
      hash: "$6$V3A0vJRwOQQXWDMM$1OWgrjU7bYxnAel5Rel4oUzz7e1FmrYGMBapBOMllBQ.AVXukDPr.rGKdJohdv8ACWwVeNYi0Nko2ZYG0MS0O/",
    },
    {
      password: "crimson willow harbor",
      hash: "$6$bA4cVD0f4WTwPkD.$1rlgp7Nl2oat2ny.RqvphI/gl5nTk.uGzTPFvEt/bu9gDT9MxzcPK9Cp0wQQyBoSFMcHGhPSxon78y44kIodu.",
    },
    {
      password: "amber shuttle zenith",
      hash: "$6$FzvxEucwxg6E04OO$Wd3XubT3un4nvfHdhUgbKuha2eYWUdaHiSY9/9hdBGoB4LLVgrio44jdZ/R3.qhrfbqsb/1Me/Wc89QUm1Zwa.",
    },
  ];

  for (const { password, hash } of vectors) {
    test(`should verify "${password}"`, () => {
      expect(verifySha512Crypt(password, hash)).toBe(true);
    });

    test(`should reject wrong password for "${password}" hash`, () => {
      expect(verifySha512Crypt("wrong password here", hash)).toBe(false);
    });
  }
});
