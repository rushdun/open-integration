// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.

#include "rushdun_bridge/link_stats.hpp"

#include <algorithm>

#include "rushdun_bridge/json_lite.hpp"

namespace rushdun
{

const char * level_name(Level level)
{
  switch (level) {
    case Level::Yellow: return "yellow";
    case Level::Red: return "red";
    default: return "ok";
  }
}

namespace
{

Level worst(Level a, Level b) {return static_cast<int>(a) >= static_cast<int>(b) ? a : b;}

void add_reason(std::vector<std::string> & reasons, const char * r)
{
  if (std::find(reasons.begin(), reasons.end(), r) == reasons.end()) {reasons.emplace_back(r);}
}

}  // namespace

LinkReport compute_link(const LinkInput & in, const LinkConfig & cfg)
{
  LinkReport r;
  const double w = in.window_s > 1e-3 ? in.window_s : 1e-3;
  r.capacity_bps = in.capacity_bps > 0.0 ? in.capacity_bps : 0.0;
  r.demand_bps = static_cast<double>(in.demand_bytes) * 8.0 / w;
  r.sent_bps = static_cast<double>(in.sent_bytes) * 8.0 / w;
  r.queue_bytes = in.queue_bytes;
  r.dropped = in.dropped;
  r.dropped_total = std::max(in.dropped_total, in.dropped);

  const bool known = r.capacity_bps > 0.0;
  if (known && r.demand_bps >= cfg.alarm_ratio * r.capacity_bps) {
    r.level = Level::Red;
    add_reason(r.reasons, "demand_over_capacity");
  } else if (known && r.demand_bps >= cfg.warn_ratio * r.capacity_bps) {
    r.level = Level::Yellow;
    add_reason(r.reasons, "demand_near_capacity");
  }
  if (cfg.growth_ticks > 0 && in.queue_growth_ticks >= cfg.growth_ticks) {
    r.level = worst(r.level, Level::Yellow);
    add_reason(r.reasons, "queue_growing");
  }
  if (in.dropped > 0) {
    r.level = Level::Red;
    add_reason(r.reasons, "dropped");
  }

  for (const auto & t : in.topics) {
    TopicReport tr;
    tr.topic = t.topic;
    tr.demand_bps = static_cast<double>(t.demand_bytes) * 8.0 / w;
    tr.rate_hz = static_cast<double>(t.messages) / w;
    tr.dropped = t.dropped;
    if (t.dropped > 0 || (known && tr.demand_bps >= cfg.alarm_ratio * r.capacity_bps)) {
      tr.level = Level::Red;
    } else if (known && tr.demand_bps >= cfg.warn_ratio * r.capacity_bps) {
      tr.level = Level::Yellow;
    }
    r.topics.push_back(std::move(tr));
  }
  std::sort(
    r.topics.begin(), r.topics.end(),
    [](const TopicReport & a, const TopicReport & b) {return a.topic < b.topic;});
  return r;
}

std::string link_message_json(const LinkReport & r, double t)
{
  std::string s = "{\"type\":\"link\",\"t\":" + json_number(t, 3);
  s += ",\"capacity_bps\":" + (r.capacity_bps > 0.0 ? json_number(r.capacity_bps, 0) : "null");
  s += ",\"demand_bps\":" + json_number(r.demand_bps, 0);
  s += ",\"sent_bps\":" + json_number(r.sent_bps, 0);
  s += ",\"queue_bytes\":" + std::to_string(r.queue_bytes);
  s += ",\"dropped\":" + std::to_string(r.dropped);
  s += ",\"dropped_total\":" + std::to_string(r.dropped_total);
  s += ",\"level\":" + json_quote(level_name(r.level));
  s += ",\"reasons\":[";
  for (size_t i = 0; i < r.reasons.size(); ++i) {
    if (i) {s += ',';}
    s += json_quote(r.reasons[i]);
  }
  s += "],\"topics\":[";
  for (size_t i = 0; i < r.topics.size(); ++i) {
    const auto & tp = r.topics[i];
    if (i) {s += ',';}
    s += "{\"topic\":" + json_quote(tp.topic);
    s += ",\"demand_bps\":" + json_number(tp.demand_bps, 0);
    s += ",\"rate_hz\":" + json_number(tp.rate_hz, 1);
    s += ",\"dropped\":" + std::to_string(tp.dropped);
    s += ",\"level\":" + json_quote(level_name(tp.level)) + "}";
  }
  s += "]}";
  return s;
}

LinkMonitor::LinkMonitor(double start_t)
: start_t_(start_t) {}

int LinkMonitor::topic_index(const std::string & topic)
{
  if (topic.empty()) {return -1;}
  auto it = topic_ids_.find(topic);
  if (it != topic_ids_.end()) {return it->second;}
  const int id = static_cast<int>(topic_names_.size());
  topic_names_.push_back(topic);
  topic_ids_[topic] = id;
  return id;
}

void LinkMonitor::prune(double t, double window_s)
{
  const double cutoff = t - window_s;
  while (!events_.empty() && events_.front().t < cutoff) {events_.pop_front();}
  // Keep enough samples to cover one window plus the sample at its start.
  while (samples_.size() > 1 && samples_[1].t <= cutoff + 1e-6) {samples_.pop_front();}
}

void LinkMonitor::on_demand(double t, const std::string & topic, size_t bytes)
{
  events_.push_back({t, Kind::Demand, topic_index(topic), bytes});
}

void LinkMonitor::on_sent(double t, size_t bytes)
{
  if (bytes == 0) {return;}
  events_.push_back({t, Kind::Sent, -1, bytes});
}

void LinkMonitor::on_dropped(double t, const std::string & topic, uint64_t count)
{
  if (count == 0) {return;}
  dropped_total_ += count;
  events_.push_back({t, Kind::Dropped, topic_index(topic), count});
}

LinkReport LinkMonitor::tick(double t, uint64_t queue_bytes, const LinkConfig & cfg)
{
  const double window = cfg.window_s > 0.1 ? cfg.window_s : 0.1;
  prune(t, window);

  // Queue growth streak, one step per tick.
  if (queue_bytes > 0 && queue_bytes > last_queue_bytes_) {
    ++growth_ticks_;
  } else {
    growth_ticks_ = 0;
  }
  last_queue_bytes_ = queue_bytes;

  LinkInput in;
  in.window_s = std::max(1e-3, std::min(window, t - start_t_));
  in.queue_bytes = queue_bytes;
  in.queue_growth_ticks = growth_ticks_;
  in.dropped_total = dropped_total_;

  std::map<int, TopicTotals> per_topic;
  for (const auto & e : events_) {
    if (e.t > t) {continue;}
    switch (e.kind) {
      case Kind::Demand:
        in.demand_bytes += e.amount;
        if (e.topic >= 0) {
          auto & tt = per_topic[e.topic];
          tt.demand_bytes += e.amount;
          tt.messages += 1;
        }
        break;
      case Kind::Sent:
        in.sent_bytes += e.amount;
        break;
      case Kind::Dropped:
        in.dropped += e.amount;
        if (e.topic >= 0) {per_topic[e.topic].dropped += e.amount;}
        break;
    }
  }
  for (auto & kv : per_topic) {
    kv.second.topic = topic_names_[static_cast<size_t>(kv.first)];
    in.topics.push_back(kv.second);
  }

  // Capacity: throughput over a full window during which every tick saw a
  // non-empty queue, i.e. the socket could not keep up the whole time.
  samples_.push_back({t, queue_bytes});
  bool covers = !samples_.empty() && samples_.front().t <= t - window + 0.25;
  bool saturated = covers;
  if (saturated) {
    for (const auto & s : samples_) {
      if (s.queue_bytes == 0) {
        saturated = false;
        break;
      }
    }
  }
  if (saturated && t - start_t_ >= window - 0.25) {
    const double bps = static_cast<double>(in.sent_bytes) * 8.0 / window;
    estimated_capacity_bps_ = std::max(estimated_capacity_bps_, bps);
  }

  in.capacity_bps = cfg.capacity_bps > 0.0 ? cfg.capacity_bps : estimated_capacity_bps_;
  return compute_link(in, cfg);
}

}  // namespace rushdun
