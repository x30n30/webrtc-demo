"""
Signaling server tests — current mesh protocol and lobby behaviour.

Each test gets a fresh server on an OS-assigned port via the `server`
fixture.  Real WebSocket connections are used; no mocking.
"""

import asyncio
import json
import pytest
import websockets

from server.signaling import start_server


# ── Fixtures ─────────────────────────────────────────────────────────────────

@pytest.fixture
async def server():
    srv = await start_server(0)
    port = srv.sockets[0].getsockname()[1]
    yield srv, port
    srv.close()
    await srv.wait_closed()


# ── Helpers ───────────────────────────────────────────────────────────────────

async def connect(port):
    return await websockets.connect(f"ws://localhost:{port}")


async def next_message(ws):
    raw = await asyncio.wait_for(ws.recv(), timeout=3)
    return json.loads(raw)


async def send_msg(ws, msg):
    await ws.send(json.dumps(msg))


# ── Tests ─────────────────────────────────────────────────────────────────────

# Test 1
async def test_server_starts_and_accepts_connection(server):
    srv, port = server
    ws = await connect(port)
    # Connection succeeded — state should be OPEN (websockets 16.x uses .state.name)
    assert ws.state.name == "OPEN"
    await ws.close()


# Test 2
async def test_first_client_receives_welcome_and_no_peer_event(server):
    srv, port = server
    ws = await connect(port)
    await send_msg(ws, {"type": "join", "room": "test-room"})
    welcome = await next_message(ws)
    assert welcome["type"] == "welcome"

    msg = None
    try:
        msg = await asyncio.wait_for(next_message(ws), timeout=0.2)
    except asyncio.TimeoutError:
        pass

    assert msg is None
    await ws.close()


# Test 3
async def test_second_client_joining_triggers_peer_joined(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-a"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    pending = asyncio.create_task(next_message(ws1))
    await send_msg(ws2, {"type": "join", "room": "room-a"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"

    msg = await pending
    assert msg["type"] == "peer-joined"
    await ws1.close()
    await ws2.close()


# Test 4
async def test_third_client_receives_two_existing_peers(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)
    ws3 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-b"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-b"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    await send_msg(ws3, {"type": "join", "room": "room-b"})
    welcome3 = await next_message(ws3)
    assert welcome3["type"] == "welcome"
    assert {peer["peerId"] for peer in welcome3["peers"]} == {welcome1["peerId"], welcome2["peerId"]}

    await ws1.close()
    await ws2.close()
    await ws3.close()


# Test 5
async def test_offer_forwarded_to_peer(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-c"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-c"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    pending = asyncio.create_task(next_message(ws2))
    await send_msg(ws1, {"to": welcome2["peerId"], "type": "offer", "sdp": {"type": "offer", "sdp": "fake-sdp"}})
    msg = await pending
    assert msg["type"] == "offer"
    assert msg["from"] == welcome1["peerId"]
    assert msg["sdp"]["sdp"] == "fake-sdp"

    await ws1.close()
    await ws2.close()


# Test 6
async def test_answer_forwarded_to_peer(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-d"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-d"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    pending = asyncio.create_task(next_message(ws1))
    await send_msg(ws2, {"to": welcome1["peerId"], "type": "answer", "sdp": {"type": "answer", "sdp": "fake-answer"}})
    msg = await pending
    assert msg["type"] == "answer"
    assert msg["from"] == welcome2["peerId"]
    assert msg["sdp"]["sdp"] == "fake-answer"

    await ws1.close()
    await ws2.close()


# Test 7
async def test_ice_candidate_forwarded_to_peer(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-e"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-e"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    pending = asyncio.create_task(next_message(ws2))
    await send_msg(ws1, {"to": welcome2["peerId"], "type": "ice-candidate", "candidate": {"candidate": "fake-ice"}})
    msg = await pending
    assert msg["type"] == "ice-candidate"
    assert msg["from"] == welcome1["peerId"]
    assert msg["candidate"]["candidate"] == "fake-ice"

    await ws1.close()
    await ws2.close()


# Test 8
async def test_client_disconnect_triggers_peer_left(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-f"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-f"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    pending = asyncio.create_task(next_message(ws1))
    await ws2.close()
    msg = await pending
    assert msg["type"] == "peer-left"

    await ws1.close()


# Test 9
async def test_list_rooms_returns_active_rooms(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-listed", "name": "Alice"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"

    pending = asyncio.create_task(next_message(ws2))
    await send_msg(ws2, {"type": "list-rooms"})
    msg = await pending

    assert msg["type"] == "rooms-list"
    assert len(msg["rooms"]) == 1
    assert msg["rooms"][0]["name"] == "room-listed"
    assert msg["rooms"][0]["count"] == 1
    assert "Alice" in msg["rooms"][0]["names"]

    await ws1.close()
    await ws2.close()


# Test 10 (was 9)
async def test_list_rooms_empty_when_no_rooms(server):
    srv, port = server
    ws = await connect(port)

    pending = asyncio.create_task(next_message(ws))
    await send_msg(ws, {"type": "list-rooms"})
    msg = await pending

    assert msg["type"] == "rooms-list"
    assert msg["rooms"] == []

    await ws.close()


# Test 11 (was 10)
async def test_peer_joined_includes_joining_peers_name(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-g", "name": "Alice"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    pending = asyncio.create_task(next_message(ws1))
    await send_msg(ws2, {"type": "join", "room": "room-g", "name": "Bob"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"

    msg = await pending
    assert msg["type"] == "peer-joined"
    assert msg["name"] == "Bob"

    await ws1.close()
    await ws2.close()


# Test 10
async def test_peek_empty_room_returns_zero_count(server):
    srv, port = server
    ws = await connect(port)

    pending = asyncio.create_task(next_message(ws))
    await send_msg(ws, {"type": "peek", "room": "empty-room"})

    msg = await pending
    assert msg["type"] == "room-status"
    assert msg["count"] == 0
    assert msg["names"] == []

    await ws.close()


# Test 11
async def test_peek_room_with_one_peer_returns_name(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-h", "name": "Alice"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"

    pending = asyncio.create_task(next_message(ws2))
    await send_msg(ws2, {"type": "peek", "room": "room-h"})

    msg = await pending
    assert msg["type"] == "room-status"
    assert msg["count"] == 1
    assert "Alice" in msg["names"]

    await ws1.close()
    await ws2.close()


# Test 12
async def test_join_without_name_defaults_to_anonymous(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-i"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    pending = asyncio.create_task(next_message(ws1))
    await send_msg(ws2, {"type": "join", "room": "room-i"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"

    msg = await pending
    assert msg["type"] == "peer-joined"
    assert msg["name"] == "Anonymous"

    await ws1.close()
    await ws2.close()


# Test 13
async def test_clear_room_sends_room_cleared_to_peers(server):
    srv, port = server
    ws1 = await connect(port)
    ws2 = await connect(port)
    ws3 = await connect(port)

    await send_msg(ws1, {"type": "join", "room": "room-j", "name": "Alice"})
    welcome1 = await next_message(ws1)
    assert welcome1["type"] == "welcome"
    await send_msg(ws2, {"type": "join", "room": "room-j", "name": "Bob"})
    welcome2 = await next_message(ws2)
    assert welcome2["type"] == "welcome"
    await next_message(ws1)  # consume peer-joined

    pending = asyncio.create_task(next_message(ws1))
    await send_msg(ws3, {"type": "clear-room", "room": "room-j"})
    msg = await pending
    assert msg["type"] == "room-cleared"

    await ws3.close()
