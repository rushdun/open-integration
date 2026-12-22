# SPDX-License-Identifier: Apache-2.0
# Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. See NOTICE.
#
# Builds the ROS-free parts of the bridge and their tests, without ROS:
#   cmake -S ros-kit/test -B build && cmake --build build && ./build/ws_server_test

cmake_minimum_required(VERSION 3.8)
project(rushdun_bridge_tests LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE RelWithDebInfo)
endif()

find_package(Threads REQUIRED)

set(KIT_DIR ${CMAKE_CURRENT_SOURCE_DIR}/..)

add_library(rushdun_ws STATIC
  ${KIT_DIR}/src/ws_server.cpp
  ${KIT_DIR}/src/link_stats.cpp
  ${KIT_DIR}/src/json_lite.cpp)
target_include_directories(rushdun_ws PUBLIC ${KIT_DIR}/include)
target_link_libraries(rushdun_ws PUBLIC Threads::Threads)
target_compile_options(rushdun_ws PRIVATE -Wall -Wextra -Wpedantic)

add_executable(ws_server_test ws_server_test.cpp)
target_link_libraries(ws_server_test rushdun_ws)
target_compile_options(ws_server_test PRIVATE -Wall -Wextra)

enable_testing()
add_test(NAME ws_server_test COMMAND ws_server_test)
