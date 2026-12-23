Object.defineProperties(process.stdin, {
  isTTY: { value: true },
  setRawMode: {
    value(isRaw: boolean) {
      process.stderr.write(isRaw ? "<raw>" : "<normal>");
      return process.stdin;
    },
  },
});
