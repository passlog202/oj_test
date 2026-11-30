#include <iostream>

int main() {
    char ch;
    while (std::cin.get(ch)) {
        if (!std::cout.put(ch)) return 1;
    }
    return std::cin.bad() ? 1 : 0;
}
