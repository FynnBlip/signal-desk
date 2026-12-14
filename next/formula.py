"""Validate custom AudioBox score expressions before legacy evaluation."""
import ast

METRICS = {"PQ", "PC", "CE", "CU", "pq", "pc", "ce", "cu"}
FUNCTIONS = {"min", "max", "abs", "round", "sqrt", "pow"}
OPERATORS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.FloorDiv, ast.Mod, ast.Pow, ast.UAdd, ast.USub)


def checked_formula(evaluate, expression, pq, pc, ce, cu):
    try:
        source = expression.strip()
        if not source or len(source) > 500:
            raise ValueError
        tree = ast.parse(source, mode="eval")
    except (AttributeError, SyntaxError, ValueError) as exc:
        raise ValueError("公式需要是长度不超过 500 的算式。") from exc

    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and type(node.value) in (float, int):
            continue
        if isinstance(node, ast.Name) and node.id in METRICS | FUNCTIONS:
            continue
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUNCTIONS and not node.keywords:
            continue
        if isinstance(node, (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Load, *OPERATORS)):
            continue
        raise ValueError("公式仅支持四项评分、算术运算和指定的数值函数。")
    return evaluate(source, pq, pc, ce, cu)
