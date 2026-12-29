# Work split into phases

**FINISH THE PHASE, THEN START THE NEXT ONE. DO NOT STOP TO REPORT BETWEEN
THEM.** A plan broken into phases is one piece of work, and a phase boundary is
a convenience for whoever is writing it — not a checkpoint the person who asked
has to attend. Handing back a finished phase and waiting turns a single
instruction into one round trip per phase, and the answer is almost always "yes,
carry on", which is a question that should not have been asked.

Stop only when you have a **question you cannot answer yourself** — two readings
of the request that lead to materially different work, or something that would
be unsafe or destructive to guess at. Anything a careful colleague would decide
on their own, decide.

> Report **at the end**: what shipped, what each phase changed, anything you
> assumed, and anything you deliberately left out. One report about the whole
> job, not five about its parts.

> **WORK SPLIT INTO PHASES RUNS THE WHOLE SUITE ONCE, AT THE END.** Scoped runs
> are how you drive a phase — they are seconds instead of minutes and they say
> whether the thing you just wrote works. They do not say whether it broke
> something three directories away, and a phase that only ever ran its own
> tests hands the next phase a base nobody has checked. Run the full suite when
> the last phase is written, not per phase.
