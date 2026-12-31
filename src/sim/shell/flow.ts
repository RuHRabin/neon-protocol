/** Ways to leave commands early. They are thrown, and caught by whatever they leave. */
export class Flow extends Error {}

/** break and continue: out of (or on with) the loop `levels` further up. */
export class LoopJump extends Flow {
  constructor(
    readonly kind: 'break' | 'continue',
    public levels: number,
    /** Exit status of the loops it ends. */
    readonly code = 0,
  ) {
    super(kind);
  }
}

/** return: out of a function or a sourced file. */
export class Return extends Flow {
  constructor(readonly code: number) {
    super('return');
  }
}

/** exit: out of the shell; or, with `leave` false, only out of this line. */
export class Exit extends Flow {
  constructor(readonly code: number, readonly leave = true) {
    super('exit');
  }
}
