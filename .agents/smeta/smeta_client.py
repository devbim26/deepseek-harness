"""Client for the smeta MCP server (НРР-2017, выгрузка 8844).

The server is reached over the streamable-HTTP MCP transport, so the module works
without registering the server in the harness. Tools exposed by the server:
``search_rascenki``, ``get_rascenka``, ``calc_position``, ``get_stats``, ``get_health``.
"""

from __future__ import annotations

import json
import os
import urllib.request
from typing import Any

DEFAULT_URL = "https://smeta.dev-bim.com/mcp"


def _endpoint() -> str:
    """Return the MCP endpoint, honouring ``SMETA_SERVER_URL`` from the environment."""
    base = os.environ.get("SMETA_SERVER_URL", DEFAULT_URL).rstrip("/")
    return base if base.endswith("/mcp") else f"{base}/mcp"


def call_tool(name: str, arguments: dict[str, Any] | None = None, *, timeout: int = 120) -> Any:
    """Call one MCP tool and return its decoded JSON payload.

    :param name: tool name registered on the server.
    :param arguments: tool arguments; empty mapping when omitted.
    :param timeout: socket timeout in seconds.
    :returns: parsed JSON document produced by the tool.
    """
    payload = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments or {}},
        },
        ensure_ascii=False,
    ).encode("utf-8")
    request = urllib.request.Request(
        _endpoint(),
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "dsh-smeta-client/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read().decode("utf-8", "replace")

    document = json.loads(body)
    if "error" in document:
        raise RuntimeError(f"{name}: {document['error']}")

    result = document.get("result", {})
    for item in result.get("content", []):
        if item.get("type") == "text":
            return json.loads(item["text"])
    raise RuntimeError(f"{name}: response carried no text content")


def stats() -> dict[str, Any]:
    """Return base statistics: record count, collections, price date and index info."""
    return call_tool("get_stats")


def health() -> dict[str, Any]:
    """Return server health: status, version and the list of registered tools."""
    return call_tool("get_health")


def search(query: str) -> list[dict[str, Any]]:
    """Search rascenki and materials by work description.

    :param query: two to four significant words.
    :returns: matching records with ``code``, ``title``, ``glava`` and ``unit``.
    """
    return call_tool("search_rascenki", {"query": query}).get("results", [])


def rascenka(code: str) -> dict[str, Any]:
    """Return the full rascenka card: notes, resources, norms and prices."""
    return call_tool("get_rascenka", {"code": code})


def position(code: str, volume: float) -> dict[str, Any]:
    """Return direct costs for one position: rascenka multiplied by volume."""
    return call_tool("calc_position", {"code": code, "volume": volume})


def main() -> None:
    """Command-line entry point for the smeta server."""
    import argparse
    import sys

    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:  # streams already UTF-8 or not reconfigurable
            pass

    parser = argparse.ArgumentParser(description="smeta MCP client")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("health", help="server health and tool list")
    sub.add_parser("stats", help="base statistics: record count, price date, index")
    search_cmd = sub.add_parser("search", help="find rascenki by work description")
    search_cmd.add_argument("query", help="two to four significant words")
    card_cmd = sub.add_parser("card", help="full rascenka card")
    card_cmd.add_argument("code", help="rascenka code, for example Е8-63-1")
    calc_cmd = sub.add_parser("calc", help="direct costs for a volume")
    calc_cmd.add_argument("code", help="rascenka code")
    calc_cmd.add_argument("volume", type=float, help="volume in the rascenka unit")
    args = parser.parse_args()

    if args.command == "health":
        result = health()
    elif args.command == "stats":
        result = stats()
    elif args.command == "search":
        result = search(args.query)
    elif args.command == "card":
        result = rascenka(args.code)
    else:
        result = position(args.code, args.volume)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
