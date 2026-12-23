// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// Minimal JSON helpers: read the top-level members of one JSON object and
// escape strings for output. Enough for the Rushdun live protocol; not a
// general JSON library.

#ifndef RUSHDUN_BRIDGE__JSON_LITE_HPP_
#define RUSHDUN_BRIDGE__JSON_LITE_HPP_

#include <map>
#include <string>

namespace rushdun
{

struct JsonValue
{
  enum class Kind { Null, Bool, Number, String, Object, Array };
  Kind kind = Kind::Null;
  bool boolean = false;
  double number = 0.0;
  std::string string;  // decoded text for String values
  std::string raw;     // exact source text of the value
};

/// Parses `text` as one JSON object and stores its top-level members in `out`.
/// Nested objects and arrays are checked and kept as raw text. Returns false
/// if the text is not a single valid JSON object.
bool parse_object(const std::string & text, std::map<std::string, JsonValue> & out);

/// Returns `s` as a quoted JSON string.
std::string json_quote(const std::string & s);

/// Formats a finite number for JSON; returns "null" for NaN or infinity.
std::string json_number(double v, int max_decimals = 6);

}  // namespace rushdun

#endif  // RUSHDUN_BRIDGE__JSON_LITE_HPP_
