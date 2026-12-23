# SPDX-License-Identifier: Apache-2.0
# Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.

cmake_minimum_required(VERSION 3.8)
project(rushdun_bridge LANGUAGES CXX)

if(NOT CMAKE_CXX_STANDARD)
  set(CMAKE_CXX_STANDARD 17)
  set(CMAKE_CXX_STANDARD_REQUIRED ON)
endif()
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)
find_package(std_msgs REQUIRED)
find_package(nav_msgs REQUIRED)
find_package(geometry_msgs REQUIRED)
find_package(Threads REQUIRED)

# WebSocket server, link statistics and JSON helpers: no ROS dependency.
add_library(rushdun_ws STATIC
  src/ws_server.cpp
  src/link_stats.cpp
  src/json_lite.cpp)
target_include_directories(rushdun_ws PUBLIC
  $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>)
target_link_libraries(rushdun_ws PUBLIC Threads::Threads)
set_target_properties(rushdun_ws PROPERTIES POSITION_INDEPENDENT_CODE ON)

add_executable(rushdun_bridge_node src/rushdun_bridge_node.cpp)
target_link_libraries(rushdun_bridge_node rushdun_ws)
ament_target_dependencies(rushdun_bridge_node rclcpp std_msgs nav_msgs geometry_msgs)

install(TARGETS rushdun_bridge_node DESTINATION lib/${PROJECT_NAME})
install(DIRECTORY launch config DESTINATION share/${PROJECT_NAME})
install(FILES LICENSE NOTICE README.md DESTINATION share/${PROJECT_NAME})

if(BUILD_TESTING)
  # Plain test executable (no test framework needed); `colcon test` runs it.
  add_executable(ws_server_test test/ws_server_test.cpp)
  target_link_libraries(ws_server_test rushdun_ws)
  add_test(NAME ws_server_test COMMAND ws_server_test)
endif()

ament_package()
