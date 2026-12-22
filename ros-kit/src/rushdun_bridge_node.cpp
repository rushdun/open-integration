// SPDX-License-Identifier: Apache-2.0
// Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
//
// rushdun_bridge_node: connects ROS 2 to the Rushdun app in the browser.
// The app connects to this node over a WebSocket on localhost and speaks the
// Rushdun JSON protocol (frame, control, state, hello, link).

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <map>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

#include "geometry_msgs/msg/twist.hpp"
#include "nav_msgs/msg/odometry.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

#include "rushdun_bridge/json_lite.hpp"
#include "rushdun_bridge/link_stats.hpp"
#include "rushdun_bridge/ws_server.hpp"

namespace rushdun
{

using Delivery = WsServer::Delivery;
using JsonObject = std::map<std::string, JsonValue>;

namespace
{

double clamp(double v, double lo, double hi) {return std::min(hi, std::max(lo, v));}

double num(const JsonObject & m, const char * key, double fallback = 0.0)
{
  auto it = m.find(key);
  if (it == m.end() || it->second.kind != JsonValue::Kind::Number || !std::isfinite(it->second.number)) {
    return fallback;
  }
  return it->second.number;
}

std::string str(const JsonObject & m, const char * key)
{
  auto it = m.find(key);
  return it != m.end() && it->second.kind == JsonValue::Kind::String ? it->second.string : "";
}

/// Canonical control message with values clamped to the protocol ranges.
std::string control_json(const JsonObject & m, double & steer, double & throttle, double & brake)
{
  steer = clamp(num(m, "steer"), -1.0, 1.0);
  throttle = clamp(num(m, "throttle"), 0.0, 1.0);
  brake = clamp(num(m, "brake"), 0.0, 1.0);
  return "{\"type\":\"control\",\"steer\":" + json_number(steer, 4) + ",\"throttle\":" +
         json_number(throttle, 4) + ",\"brake\":" + json_number(brake, 4) + "}";
}

}  // namespace

class RushdunBridge : public rclcpp::Node
{
public:
  explicit RushdunBridge(const rclcpp::NodeOptions & options = rclcpp::NodeOptions())
  : Node("rushdun_bridge", options), steady_clock_(RCL_STEADY_TIME)
  {
    const auto host = declare_parameter<std::string>("host", "127.0.0.1");
    const auto port = declare_parameter<int64_t>("port", 8765);
    ego_topic_ = declare_parameter<std::string>("ego_topic", "/odom");
    frame_topic_ = declare_parameter<std::string>("frame_topic", "/rushdun/frame");
    state_topic_ = declare_parameter<std::string>("state_topic", "/rushdun/state");
    control_topic_ = declare_parameter<std::string>("control_topic", "/rushdun/control");
    cmd_vel_topic_ = declare_parameter<std::string>("cmd_vel_topic", "");
    control_in_topic_ = declare_parameter<std::string>("control_in_topic", "/rushdun/control_in");
    max_rate_hz_ = declare_parameter<double>("max_rate_hz", 30.0);
    const auto max_queue = declare_parameter<int64_t>("max_queue_bytes", 4194304);
    const auto max_message = declare_parameter<int64_t>("max_message_bytes", 1048576);
    const auto max_clients = declare_parameter<int64_t>("max_clients", 8);
    link_.capacity_bps = declare_parameter<double>("link_capacity_bps", 0.0);
    link_.warn_ratio = declare_parameter<double>("warn_ratio", 0.70);
    link_.alarm_ratio = declare_parameter<double>("alarm_ratio", 0.90);
    const auto origins = declare_parameter<std::vector<std::string>>(
      "allowed_origins",
      std::vector<std::string>{"https://rushdun.pages.dev", "https://*.rushdun.pages.dev",
        "https://rushdun.github.io", "http://localhost", "http://localhost:*",
        "http://127.0.0.1", "http://127.0.0.1:*"});
    const auto allow_missing_origin = declare_parameter<bool>("allow_missing_origin", true);
    relay_ = declare_parameter<bool>("relay_between_clients", true);

    if (port < 0 || port > 65535) {
      throw std::invalid_argument("parameter 'port' must be 0 to 65535");
    }
    if (link_.alarm_ratio <= 0.0) {link_.alarm_ratio = 0.90;}
    if (link_.warn_ratio <= 0.0 || link_.warn_ratio > link_.alarm_ratio) {
      RCLCPP_WARN(get_logger(), "warn_ratio must be > 0 and <= alarm_ratio; using %.2f",
        link_.alarm_ratio);
      link_.warn_ratio = std::min(std::max(link_.warn_ratio, 0.01), link_.alarm_ratio);
    }
    if (!control_in_topic_.empty() && control_in_topic_ == control_topic_) {
      RCLCPP_WARN(get_logger(), "control_in_topic equals control_topic; control from WebSocket "
        "clients will be sent back to the app");
    }

    // ROS side.
    state_pub_ = create_publisher<std_msgs::msg::String>(state_topic_, 10);
    control_pub_ = create_publisher<std_msgs::msg::String>(control_topic_, 10);
    if (!cmd_vel_topic_.empty()) {
      cmd_vel_pub_ = create_publisher<geometry_msgs::msg::Twist>(cmd_vel_topic_, 10);
    }
    if (!ego_topic_.empty()) {
      odom_sub_ = create_subscription<nav_msgs::msg::Odometry>(
        ego_topic_, rclcpp::SensorDataQoS(),
        [this](nav_msgs::msg::Odometry::ConstSharedPtr msg) {on_odom(*msg);});
    }
    if (!frame_topic_.empty()) {
      frame_sub_ = create_subscription<std_msgs::msg::String>(
        frame_topic_, 10, [this](std_msgs::msg::String::ConstSharedPtr msg) {on_frame(msg->data);});
    }
    if (!control_in_topic_.empty()) {
      control_in_sub_ = create_subscription<std_msgs::msg::String>(
        control_in_topic_, 10,
        [this](std_msgs::msg::String::ConstSharedPtr msg) {on_control_in(msg->data);});
    }

    // WebSocket side.
    WsServer::Options opt;
    opt.host = host;
    opt.port = static_cast<uint16_t>(port);
    opt.max_queue_bytes = static_cast<size_t>(std::max<int64_t>(max_queue, 65536));
    opt.max_message_bytes = static_cast<size_t>(std::max<int64_t>(max_message, 4096));
    opt.max_clients = static_cast<size_t>(std::max<int64_t>(max_clients, 1));
    opt.allowed_origins = origins;
    if (std::find(origins.begin(), origins.end(), "*") != origins.end()) {
      opt.allowed_origins.clear();  // "*" allows every origin
    }
    opt.allow_missing_origin = allow_missing_origin;
    server_ = std::make_unique<WsServer>(opt);
    server_->on_log = [this](const std::string & line) {RCLCPP_INFO(get_logger(), "%s", line.c_str());};
    server_->on_message = [this](WsServer::ClientId id, const std::string & text) {
        on_ws_message(id, text);
      };
    std::string error;
    if (!server_->start(&error)) {
      throw std::runtime_error("WebSocket server: " + error);
    }
    RCLCPP_INFO(get_logger(), "Rushdun bridge listening on ws://%s:%u", host.c_str(), server_->port());

    if (max_rate_hz_ > 0.0) {
      const auto period = std::chrono::duration<double>(1.0 / max_rate_hz_);
      frame_timer_ = create_wall_timer(
        std::chrono::duration_cast<std::chrono::nanoseconds>(period), [this] {flush_frames();});
    }
    link_timer_ = create_wall_timer(std::chrono::seconds(1), [this] {send_link_status();});
  }

  ~RushdunBridge() override
  {
    if (server_) {server_->stop();}
  }

private:
  // ---------------------------------------------------------------- ROS -> app

  void on_odom(const nav_msgs::msg::Odometry & m)
  {
    const auto & p = m.pose.pose.position;
    const auto & q = m.pose.pose.orientation;
    const auto & lin = m.twist.twist.linear;
    const double yaw = std::atan2(2.0 * (q.w * q.z + q.x * q.y), 1.0 - 2.0 * (q.y * q.y + q.z * q.z));
    const double speed = std::hypot(lin.x, lin.y);
    const double v = lin.x < 0.0 ? -speed : speed;
    const double t = static_cast<double>(m.header.stamp.sec) + m.header.stamp.nanosec * 1e-9;
    if (!std::isfinite(p.x) || !std::isfinite(p.y) || !std::isfinite(p.z) || !std::isfinite(yaw) ||
      !std::isfinite(v))
    {
      return;
    }
    std::string json = "{\"type\":\"frame\",\"t\":" + json_number(t, 3) + ",\"ego\":{\"x\":" +
      json_number(p.x, 4) + ",\"y\":" + json_number(p.y, 4) + ",\"z\":" + json_number(p.z, 4) +
      ",\"yaw\":" + json_number(yaw, 5) + ",\"v\":" + json_number(v, 3) + "}}";
    queue_frame(ego_topic_, std::move(json));
  }

  void on_frame(const std::string & text)
  {
    JsonObject m;
    if (!parse_object(text, m) || str(m, "type") != "frame") {
      RCLCPP_WARN_THROTTLE(get_logger(), steady_clock_, 5000,
        "Ignoring a message on %s: it is not a JSON object with \"type\":\"frame\"",
        frame_topic_.c_str());
      return;
    }
    queue_frame(frame_topic_, text);
  }

  void on_control_in(const std::string & text)
  {
    JsonObject m;
    if (!parse_object(text, m) || (m.count("type") && str(m, "type") != "control")) {
      RCLCPP_WARN_THROTTLE(get_logger(), steady_clock_, 5000,
        "Ignoring a message on %s: expected {\"steer\":..,\"throttle\":..,\"brake\":..}",
        control_in_topic_.c_str());
      return;
    }
    double s, th, b;
    server_->broadcast(control_json(m, s, th, b), control_in_topic_, Delivery::Reliable);
  }

  /// Frames are rate limited per source topic: the newest one waits for the
  /// next timer tick and replaces any older one still waiting.
  void queue_frame(const std::string & topic, std::string json)
  {
    if (max_rate_hz_ <= 0.0) {
      server_->broadcast(json, topic, Delivery::Droppable);
      return;
    }
    std::lock_guard<std::mutex> lk(pending_mu_);
    pending_[topic] = std::move(json);
  }

  void flush_frames()
  {
    std::map<std::string, std::string> out;
    {
      std::lock_guard<std::mutex> lk(pending_mu_);
      out.swap(pending_);
    }
    for (const auto & kv : out) {server_->broadcast(kv.second, kv.first, Delivery::Droppable);}
  }

  // ---------------------------------------------------------------- app -> ROS

  void on_ws_message(WsServer::ClientId id, const std::string & text)
  {
    JsonObject m;
    if (!parse_object(text, m)) {
      RCLCPP_DEBUG(get_logger(), "client %lu sent a message that is not a JSON object",
        static_cast<unsigned long>(id));
      return;
    }
    const std::string type = str(m, "type");
    if (type == "state") {
      std_msgs::msg::String out;
      out.data = text;
      state_pub_->publish(out);
      if (relay_) {server_->broadcast(text, "relay:state", Delivery::Reliable, id);}
    } else if (type == "control") {
      double steer, throttle, brake;
      std_msgs::msg::String out;
      out.data = control_json(m, steer, throttle, brake);
      control_pub_->publish(out);
      if (cmd_vel_pub_) {
        geometry_msgs::msg::Twist tw;
        tw.linear.x = throttle - brake;
        tw.angular.z = -steer;
        cmd_vel_pub_->publish(tw);
      }
      if (relay_) {server_->broadcast(out.data, "relay:control", Delivery::Reliable, id);}
    } else if (type == "frame") {
      if (relay_) {server_->broadcast(text, "relay:frame", Delivery::Droppable, id);}
    } else if (type == "hello") {
      RCLCPP_INFO(get_logger(), "client %lu says hello: %s version %s",
        static_cast<unsigned long>(id), str(m, "client").c_str(),
        m.count("version") ? m["version"].raw.c_str() : "?");
    }
  }

  // ---------------------------------------------------------------- link status

  void send_link_status()
  {
    const double t = now().seconds();
    for (const auto & cr : server_->link_reports(link_)) {
      server_->send(cr.id, link_message_json(cr.report, t), "", Delivery::Reliable);
      if (cr.report.level == Level::Ok) {continue;}
      std::string why;
      for (const auto & r : cr.report.reasons) {why += (why.empty() ? "" : ", ") + r;}
      const std::string cap = cr.report.capacity_bps > 0.0 ?
        json_number(cr.report.capacity_bps / 1000.0, 0) + " kbit/s" : "unknown";
      if (cr.report.level == Level::Red) {
        RCLCPP_WARN_THROTTLE(get_logger(), steady_clock_, 5000,
          "Link to %s is RED (%s): demand %.0f kbit/s, capacity %s, queue %lu B, dropped %lu",
          cr.peer.c_str(), why.c_str(), cr.report.demand_bps / 1000.0, cap.c_str(),
          static_cast<unsigned long>(cr.report.queue_bytes),
          static_cast<unsigned long>(cr.report.dropped));
      } else {
        RCLCPP_WARN_THROTTLE(get_logger(), steady_clock_, 10000,
          "Link to %s is YELLOW (%s): demand %.0f kbit/s, capacity %s, queue %lu B",
          cr.peer.c_str(), why.c_str(), cr.report.demand_bps / 1000.0, cap.c_str(),
          static_cast<unsigned long>(cr.report.queue_bytes));
      }
    }
  }

  std::string ego_topic_, frame_topic_, state_topic_, control_topic_, cmd_vel_topic_,
    control_in_topic_;
  double max_rate_hz_ = 30.0;
  bool relay_ = true;
  LinkConfig link_;
  rclcpp::Clock steady_clock_;

  std::mutex pending_mu_;
  std::map<std::string, std::string> pending_;

  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr state_pub_, control_pub_;
  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr cmd_vel_pub_;
  rclcpp::Subscription<nav_msgs::msg::Odometry>::SharedPtr odom_sub_;
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr frame_sub_, control_in_sub_;
  rclcpp::TimerBase::SharedPtr frame_timer_, link_timer_;
  std::unique_ptr<WsServer> server_;  // last: stopped and destroyed first
};

}  // namespace rushdun

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  int code = 0;
  try {
    rclcpp::spin(std::make_shared<rushdun::RushdunBridge>());
  } catch (const std::exception & e) {
    RCLCPP_FATAL(rclcpp::get_logger("rushdun_bridge"), "%s", e.what());
    code = 1;
  }
  rclcpp::shutdown();
  return code;
}
