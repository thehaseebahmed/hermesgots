"""The process a code step's JavaScript runs in. ``automation_code.run`` starts one a step, with ``-I -S``."""

import json
import sys

# The answer is made with the engine's own JSON, taken before the code could replace it.
_CALL = """
(() => {
    const read = JSON.parse, write = JSON.stringify;
    return (work, inputs) => {
        const value = work(read(inputs));
        if (value instanceof Promise) throw new Error('Code steps can’t wait: return a value, not a promise.');
        return value === undefined ? 'null' : (write(value) ?? 'null');
    };
})()
"""


def _answer(asked: dict) -> dict:
    import quickjs  # only this process loads the engine

    limits = asked["limits"]
    context = quickjs.Context()
    context.set_memory_limit(limits["memory"])
    context.set_max_stack_size(limits["stack"])
    context.set_time_limit(limits["seconds"])
    try:
        call = context.eval(_CALL)
        program = f"(function (inputs) {{'use strict';\n{asked['code']}\n}})"
        text = call(context.eval(program), json.dumps(asked["inputs"]))
    except quickjs.JSException as error:
        said = str(error).strip().splitlines()[0] if str(error).strip() else "The code failed."
        if "interrupted" in said:
            said = f"The code ran past {limits['seconds']} seconds."
        elif "out of memory" in said or said == "null":
            said = "The code used too much memory."
        return {"error": said[:2000]}
    if len(text) > limits["output"]:
        return {"error": "The code returned too much."}
    return {"result": json.loads(text)}


if __name__ == "__main__":
    sys.path.append(sys.argv[1])
    sys.stdout.write(json.dumps(_answer(json.loads(sys.stdin.buffer.read()))))
