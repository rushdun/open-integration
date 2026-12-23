// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// Link status: compares what a connection is asked to send (demand) with what
// the socket actually takes (throughput) and rates the link ok, yellow or red.
// No ROS and no sockets here, so it can be unit tested with synthetic times.

#ifndef RUSHDUN_BRIDGE__LINK_STATS_HPP_
#define RUSHDUN_BRIDGE__LINK_STATS_HPP_

#include <cstddef>
#include <cstdint>
#include <deque>
#include <map>
#include <string>
#include <vector>

namespace rushdun
{

enum class Level { Ok = 0, Yellow = 1, Red = 2 };

/// "ok", "yellow" or "red".
const char * level_name(Level level);

struct LinkConfig
{
  double window_s = 2.0;      // rolling window for every rate
  double warn_ratio = 0.70;   // yellow when demand >= warn_ratio * capacity
  double alarm_ratio = 0.90;  // red when demand >= alarm_ratio * capacity
  int growth_ticks = 3;       // yellow when the queue grew this many ticks in a row
  double capacity_bps = 0.0;  // > 0: fixed link capacity in bit/s; 0: estimate it
};

/// Totals for one topic over one window.
struct TopicTotals
{
  std::string topic;
  uint64_t demand_bytes = 0;
  uint64_t messages = 0;
  uint64_t dropped = 0;
};

/// Everything compute_link needs about one connection and one window.
struct LinkInput
{
  double window_s = 2.0;          // length of the window the totals cover
  uint64_t demand_bytes = 0;      // bytes the connection was asked to send
  uint64_t sent_bytes = 0;        // bytes written to the socket
  uint64_t dropped = 0;           // messages dropped from the send queue
  uint64_t dropped_total = 0;     // messages dropped since the connection opened
  uint64_t queue_bytes = 0;       // bytes waiting in the send queue now
  int queue_growth_ticks = 0;     // ticks in a row the queue has grown
  double capacity_bps = 0.0;      // link capacity in bit/s; <= 0 means unknown
  std::vector<TopicTotals> topics;
};

struct TopicReport
{
  std::string topic;
  double demand_bps = 0.0;
  double rate_hz = 0.0;
  uint64_t dropped = 0;
  Level level = Level::Ok;
};

struct LinkReport
{
  double capacity_bps = 0.0;  // <= 0: unknown, sent as null
  double demand_bps = 0.0;
  double sent_bps = 0.0;
  uint64_t queue_bytes = 0;
  uint64_t dropped = 0;        // in the window
  uint64_t dropped_total = 0;  // since the connection opened
  Level level = Level::Ok;
  std::vector<std::string> reasons;  // why the level is not ok
  std::vector<TopicReport> topics;
};

/// Pure function: rates one window. All rates are bit/s except rate_hz.
LinkReport compute_link(const LinkInput & in, const LinkConfig & cfg);

/// The {"type":"link", ...} message for the app, as one line of JSON.
std::string link_message_json(const LinkReport & report, double t);

/// Rolling-window bookkeeping for one connection. Times are seconds on any
/// monotonic clock; the caller passes them in so tests can control time.
class LinkMonitor
{
public:
  explicit LinkMonitor(double start_t = 0.0);

  /// The connection was asked to send `bytes` for `topic` (empty topic:
  /// counted in the totals but not listed per topic).
  void on_demand(double t, const std::string & topic, size_t bytes);
  /// `bytes` were written to the socket.
  void on_sent(double t, size_t bytes);
  /// `count` messages of `topic` were dropped from the send queue.
  void on_dropped(double t, const std::string & topic, uint64_t count = 1);

  /// Call once per second: closes the window ending at `t` and rates it.
  LinkReport tick(double t, uint64_t queue_bytes, const LinkConfig & cfg);

  /// Highest sustained throughput seen while the queue stayed non-empty
  /// (bit/s), or 0 if the link has never been saturated.
  double estimated_capacity_bps() const {return estimated_capacity_bps_;}

private:
  enum class Kind : uint8_t { Demand, Sent, Dropped };
  struct Event
  {
    double t;
    Kind kind;
    int topic;  // index into topic_names_, -1 for none
    uint64_t amount;  // bytes for Demand/Sent, count for Dropped
  };
  struct Sample
  {
    double t;
    uint64_t queue_bytes;
  };

  int topic_index(const std::string & topic);
  void prune(double t, double window_s);

  double start_t_;
  std::deque<Event> events_;
  std::deque<Sample> samples_;
  std::vector<std::string> topic_names_;
  std::map<std::string, int> topic_ids_;
  uint64_t last_queue_bytes_ = 0;
  int growth_ticks_ = 0;
  uint64_t dropped_total_ = 0;
  double estimated_capacity_bps_ = 0.0;
};

}  // namespace rushdun

#endif  // RUSHDUN_BRIDGE__LINK_STATS_HPP_
