// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.

#include "rushdun_bridge/json_lite.hpp"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace rushdun
{
namespace
{

constexpr int kMaxDepth = 64;

struct Parser
{
  const std::string & s;
  size_t i = 0;

  void ws()
  {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) {
      ++i;
    }
  }

  static void put_utf8(std::string & out, unsigned cp)
  {
    if (cp < 0x80) {
      out += static_cast<char>(cp);
    } else if (cp < 0x800) {
      out += static_cast<char>(0xC0 | (cp >> 6));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else if (cp < 0x10000) {
      out += static_cast<char>(0xE0 | (cp >> 12));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else {
      out += static_cast<char>(0xF0 | (cp >> 18));
      out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    }
  }

  bool hex4(unsigned & cp)
  {
    if (i + 4 > s.size()) {return false;}
    cp = 0;
    for (int k = 0; k < 4; ++k) {
      const char c = s[i++];
      cp <<= 4;
      if (c >= '0' && c <= '9') {cp |= static_cast<unsigned>(c - '0');} else if (c >= 'a' && c <= 'f') {
        cp |= static_cast<unsigned>(c - 'a' + 10);
      } else if (c >= 'A' && c <= 'F') {cp |= static_cast<unsigned>(c - 'A' + 10);} else {return false;}
    }
    return true;
  }

  bool string(std::string & out)
  {
    if (i >= s.size() || s[i] != '"') {return false;}
    ++i;
    while (i < s.size()) {
      const unsigned char c = static_cast<unsigned char>(s[i++]);
      if (c == '"') {return true;}
      if (c < 0x20) {return false;}
      if (c != '\\') {
        out += static_cast<char>(c);
        continue;
      }
      if (i >= s.size()) {return false;}
      const char e = s[i++];
      switch (e) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': {
            unsigned cp = 0;
            if (!hex4(cp)) {return false;}
            if (cp >= 0xD800 && cp <= 0xDBFF) {
              unsigned lo = 0;
              if (i + 2 > s.size() || s[i] != '\\' || s[i + 1] != 'u') {return false;}
              i += 2;
              if (!hex4(lo) || lo < 0xDC00 || lo > 0xDFFF) {return false;}
              cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
              return false;
            }
            put_utf8(out, cp);
            break;
          }
        default: return false;
      }
    }
    return false;
  }

  bool number(double & out)
  {
    const size_t start = i;
    if (i < s.size() && s[i] == '-') {++i;}
    if (i >= s.size()) {return false;}
    if (s[i] == '0') {
      ++i;
    } else if (s[i] >= '1' && s[i] <= '9') {
      while (i < s.size() && s[i] >= '0' && s[i] <= '9') {++i;}
    } else {
      return false;
    }
    if (i < s.size() && s[i] == '.') {
      ++i;
      if (i >= s.size() || s[i] < '0' || s[i] > '9') {return false;}
      while (i < s.size() && s[i] >= '0' && s[i] <= '9') {++i;}
    }
    if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
      ++i;
      if (i < s.size() && (s[i] == '+' || s[i] == '-')) {++i;}
      if (i >= s.size() || s[i] < '0' || s[i] > '9') {return false;}
      while (i < s.size() && s[i] >= '0' && s[i] <= '9') {++i;}
    }
    out = std::strtod(s.substr(start, i - start).c_str(), nullptr);
    return true;
  }

  bool literal(const char * word)
  {
    const size_t n = std::strlen(word);
    if (s.compare(i, n, word) != 0) {return false;}
    i += n;
    return true;
  }

  bool value(JsonValue & v, int depth)
  {
    if (depth > kMaxDepth) {return false;}
    ws();
    if (i >= s.size()) {return false;}
    const size_t start = i;
    const char c = s[i];
    bool ok = false;
    if (c == '{') {
      v.kind = JsonValue::Kind::Object;
      ok = object(nullptr, depth + 1);
    } else if (c == '[') {
      v.kind = JsonValue::Kind::Array;
      ok = array(depth + 1);
    } else if (c == '"') {
      v.kind = JsonValue::Kind::String;
      ok = string(v.string);
    } else if (c == 't') {
      v.kind = JsonValue::Kind::Bool;
      v.boolean = true;
      ok = literal("true");
    } else if (c == 'f') {
      v.kind = JsonValue::Kind::Bool;
      ok = literal("false");
    } else if (c == 'n') {
      v.kind = JsonValue::Kind::Null;
      ok = literal("null");
    } else {
      v.kind = JsonValue::Kind::Number;
      ok = number(v.number);
    }
    if (ok) {v.raw = s.substr(start, i - start);}
    return ok;
  }

  bool array(int depth)
  {
    ++i;  // '['
    ws();
    if (i < s.size() && s[i] == ']') {
      ++i;
      return true;
    }
    for (;;) {
      JsonValue item;
      if (!value(item, depth)) {return false;}
      ws();
      if (i >= s.size()) {return false;}
      if (s[i] == ',') {
        ++i;
        continue;
      }
      if (s[i] == ']') {
        ++i;
        return true;
      }
      return false;
    }
  }

  bool object(std::map<std::string, JsonValue> * out, int depth)
  {
    if (depth > kMaxDepth) {return false;}
    ++i;  // '{'
    ws();
    if (i < s.size() && s[i] == '}') {
      ++i;
      return true;
    }
    for (;;) {
      ws();
      std::string key;
      if (!string(key)) {return false;}
      ws();
      if (i >= s.size() || s[i] != ':') {return false;}
      ++i;
      JsonValue v;
      if (!value(v, depth)) {return false;}
      if (out) {(*out)[key] = std::move(v);}
      ws();
      if (i >= s.size()) {return false;}
      if (s[i] == ',') {
        ++i;
        continue;
      }
      if (s[i] == '}') {
        ++i;
        return true;
      }
      return false;
    }
  }
};

}  // namespace

bool parse_object(const std::string & text, std::map<std::string, JsonValue> & out)
{
  out.clear();
  Parser p{text};
  p.ws();
  if (p.i >= text.size() || text[p.i] != '{') {return false;}
  if (!p.object(&out, 1)) {
    out.clear();
    return false;
  }
  p.ws();
  if (p.i != text.size()) {
    out.clear();
    return false;
  }
  return true;
}

std::string json_quote(const std::string & s)
{
  std::string out;
  out.reserve(s.size() + 2);
  out += '"';
  for (const char ch : s) {
    const unsigned char c = static_cast<unsigned char>(ch);
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out += ch;
        }
    }
  }
  out += '"';
  return out;
}

std::string json_number(double v, int max_decimals)
{
  if (!std::isfinite(v)) {return "null";}
  if (max_decimals < 0) {max_decimals = 0;}
  if (max_decimals > 9) {max_decimals = 9;}
  char buf[64];
  std::snprintf(buf, sizeof(buf), "%.*f", max_decimals, v);
  std::string out(buf);
  if (out.find('.') != std::string::npos) {
    while (!out.empty() && out.back() == '0') {out.pop_back();}
    if (!out.empty() && out.back() == '.') {out.pop_back();}
  }
  if (out == "-0") {out = "0";}
  return out;
}

}  // namespace rushdun
